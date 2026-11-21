use reqwest::{Client, Method, RequestBuilder, Response, StatusCode, Url};
use serde::{Deserialize, Serialize};
use serde_json::json;
use std::time::Duration;
use tauri::State;
use tokio::sync::Mutex;
use uuid::Uuid;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub(crate) enum IdentityError {
    Configuration,
    SecureStorage,
    OutboxStorage,
    Connection,
    InvalidInput,
    Unauthorized,
    AccountChanged,
    Forbidden,
    NotFound,
    Conflict,
    RateLimited,
    Unavailable,
    GoogleFailed,
    GoogleExpired,
}

type Result<T> = std::result::Result<T, IdentityError>;

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Account {
    id: Uuid,
    email: String,
    display_name: Option<String>,
    timezone: Option<String>,
    onboarding_completed_at: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct SessionGrant {
    user: Account,
    access_token: String,
    refresh_token: String,
}

#[derive(Deserialize)]
struct Envelope<T> {
    data: T,
}

#[derive(Deserialize)]
#[serde(rename_all = "lowercase")]
pub(crate) enum AuthMode {
    Login,
    Register,
}

impl AuthMode {
    fn endpoint(&self) -> &'static str {
        match self {
            Self::Login => "v1/auth/login",
            Self::Register => "v1/auth/register",
        }
    }
}

#[derive(Deserialize, Serialize)]
#[serde(tag = "step", rename_all = "lowercase", deny_unknown_fields)]
pub(crate) enum ProfileUpdate {
    Name {
        #[serde(rename = "displayName")]
        display_name: String,
    },
    Timezone {
        timezone: String,
    },
}

pub(crate) struct Identity(Mutex<Result<Session>>);

impl Identity {
    pub(crate) fn new() -> Self {
        Self(Mutex::new(Session::new()))
    }

    pub(crate) async fn with_outbox<T>(
        &self,
        owner: Uuid,
        operation: impl FnOnce(&str, &[u8]) -> Result<T>,
    ) -> Result<T> {
        let state = self.0.lock().await;
        let session = state.as_ref().map_err(|error| *error)?;
        session.verify_owner(owner)?;
        operation(
            &session.api.origin().ascii_serialization(),
            &session.outbox_key()?,
        )
    }

    pub(crate) async fn execution<T: serde::de::DeserializeOwned>(
        &self,
        method: Method,
        path: &str,
        cursor: Option<&str>,
        owner: Option<Uuid>,
        body: Option<serde_json::Value>,
    ) -> Result<T> {
        let mut state = self.0.lock().await;
        let session = state.as_mut().map_err(|error| *error)?;
        if let Some(owner) = owner {
            session.verify_owner(owner)?;
        }
        let mut url = session.endpoint(path);
        if let Some(cursor) = cursor {
            url.query_pairs_mut().append_pair("cursor", cursor);
        }
        let mut request = session.client.request(method, url);
        if let Some(owner) = owner {
            request = request.header("X-Almostflow-Account", owner.to_string());
        }
        if let Some(body) = body {
            request = request.json(&body);
        }
        parse(session.authenticated_request(request).await?).await
    }

    pub(crate) async fn google_authorization(
        &self,
        challenge: &str,
        client_state: &str,
    ) -> Result<String> {
        #[derive(Deserialize)]
        #[serde(rename_all = "camelCase")]
        struct Authorization {
            authorization_url: String,
        }

        let state = self.0.lock().await;
        let session = state.as_ref().map_err(|error| *error)?;
        session.require_signed_out()?;
        let request = session
            .request(Method::POST, "v1/auth/google/native/start")
            .json(&json!({
                "platform": "DESKTOP",
                "codeChallenge": challenge,
                "clientState": client_state,
            }));
        drop(state);
        let authorization: Authorization = data(request).await?;
        Ok(authorization.authorization_url)
    }

    pub(crate) async fn google_redeem(&self, code: &str, verifier: &str) -> Result<Account> {
        let mut state = self.0.lock().await;
        let session = state.as_mut().map_err(|error| *error)?;
        session.require_signed_out()?;
        let grant = data(
            session
                .request(Method::POST, "v1/auth/google/native/redeem")
                .json(&json!({
                    "platform": "DESKTOP",
                    "code": code,
                    "codeVerifier": verifier,
                })),
        )
        .await
        .map_err(|error| match error {
            IdentityError::Unauthorized => IdentityError::GoogleFailed,
            other => other,
        })?;
        session.accept_grant(grant).await
    }
}

struct Session {
    api: Url,
    client: Client,
    access_token: Option<String>,
    account_id: Option<Uuid>,
}

fn api_origin(value: &str, allow_loopback_http: bool) -> Result<Url> {
    let url = Url::parse(value).map_err(|_| IdentityError::Configuration)?;
    let loopback = matches!(
        url.host(),
        Some(url::Host::Ipv4(ip)) if ip.is_loopback()
    ) || matches!(
        url.host(),
        Some(url::Host::Ipv6(ip)) if ip.is_loopback()
    );
    if url.host().is_none()
        || !url.username().is_empty()
        || url.password().is_some()
        || url.path() != "/"
        || url.query().is_some()
        || url.fragment().is_some()
        || !(url.scheme() == "https" || (allow_loopback_http && loopback && url.scheme() == "http"))
    {
        return Err(IdentityError::Configuration);
    }
    Ok(url)
}

impl Session {
    fn new() -> Result<Self> {
        let value = option_env!("ALMOSTFLOW_DESKTOP_API_URL")
            .or_else(|| cfg!(debug_assertions).then_some("http://127.0.0.1:3001"))
            .ok_or(IdentityError::Configuration)?;
        let api = api_origin(value, cfg!(debug_assertions))?;
        let client = Client::builder()
            .redirect(reqwest::redirect::Policy::none())
            .no_proxy()
            .connect_timeout(Duration::from_secs(5))
            .timeout(Duration::from_secs(15))
            .build()
            .map_err(|_| IdentityError::Configuration)?;
        Ok(Self {
            api,
            client,
            access_token: None,
            account_id: None,
        })
    }

    fn endpoint(&self, path: &str) -> Url {
        let mut url = self.api.clone();
        url.set_path(path);
        url
    }

    fn request(&self, method: Method, path: &str) -> RequestBuilder {
        self.client.request(method, self.endpoint(path))
    }

    #[cfg(any(windows, target_os = "macos"))]
    fn credential(&self) -> Result<keyring::Entry> {
        self.named_credential("session")
    }

    #[cfg(any(windows, target_os = "macos"))]
    fn named_credential(&self, name: &str) -> Result<keyring::Entry> {
        let origin = self.api.origin().ascii_serialization();
        keyring::Entry::new(&format!("dev.almostflow.desktop:{origin}"), name)
            .map_err(|_| IdentityError::SecureStorage)
    }

    fn verify_owner(&self, owner: Uuid) -> Result<()> {
        if self.account_id == Some(owner) {
            Ok(())
        } else {
            Err(IdentityError::Unauthorized)
        }
    }

    #[cfg(any(windows, target_os = "macos"))]
    fn outbox_key(&self) -> Result<Vec<u8>> {
        let entry = self.named_credential("task-outbox-v1")?;
        match entry.get_secret() {
            Ok(key) if key.len() == 32 => Ok(key),
            Err(keyring::Error::NoEntry) => {
                let mut key = vec![0; 32];
                getrandom::fill(&mut key).map_err(|_| IdentityError::SecureStorage)?;
                entry
                    .set_secret(&key)
                    .map_err(|_| IdentityError::SecureStorage)?;
                Ok(key)
            }
            _ => Err(IdentityError::SecureStorage),
        }
    }

    #[cfg(not(any(windows, target_os = "macos")))]
    fn outbox_key(&self) -> Result<Vec<u8>> {
        Err(IdentityError::SecureStorage)
    }

    fn stored_token(&self) -> Result<Option<String>> {
        #[cfg(any(windows, target_os = "macos"))]
        match self.credential()?.get_password() {
            Ok(token) => Ok(Some(token)),
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(_) => Err(IdentityError::SecureStorage),
        }
        #[cfg(not(any(windows, target_os = "macos")))]
        Err(IdentityError::SecureStorage)
    }

    #[cfg(any(windows, target_os = "macos"))]
    fn store_token(&self, token: &str) -> Result<()> {
        self.credential()?
            .set_password(token)
            .map_err(|_| IdentityError::SecureStorage)
    }

    #[cfg(not(any(windows, target_os = "macos")))]
    fn store_token(&self, _token: &str) -> Result<()> {
        Err(IdentityError::SecureStorage)
    }

    fn clear_tokens(&mut self) -> Result<()> {
        self.access_token = None;
        self.account_id = None;
        #[cfg(any(windows, target_os = "macos"))]
        match self.credential()?.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(_) => Err(IdentityError::SecureStorage),
        }
        #[cfg(not(any(windows, target_os = "macos")))]
        Err(IdentityError::SecureStorage)
    }

    async fn accept_grant(&mut self, grant: SessionGrant) -> Result<Account> {
        if let Err(error) = self.store_token(&grant.refresh_token) {
            // A grant we cannot persist should not leave an active device session behind.
            let _ = send(
                self.request(Method::POST, "v1/auth/logout")
                    .bearer_auth(&grant.access_token),
            )
            .await;
            return Err(error);
        }
        self.access_token = Some(grant.access_token);
        self.account_id = Some(grant.user.id);
        Ok(grant.user)
    }

    fn require_signed_out(&self) -> Result<()> {
        // If a previous session exists, the renderer must restore or sign it out before replacing it.
        if self.access_token.is_some() || self.stored_token()?.is_some() {
            return Err(IdentityError::Unavailable);
        }
        Ok(())
    }

    async fn login(&mut self, mode: AuthMode, email: String, password: String) -> Result<Account> {
        self.require_signed_out()?;
        let grant = data(
            self.request(Method::POST, mode.endpoint()).json(&json!({
                "email": email,
                "password": password,
                "device": { "platform": "DESKTOP", "name": if cfg!(windows) { "Windows desktop" } else { "macOS desktop" } }
            })),
        )
        .await?;
        self.accept_grant(grant).await
    }

    async fn refresh(&mut self) -> Result<Option<Account>> {
        let Some(token) = self.stored_token()? else {
            return Ok(None);
        };
        let request = self
            .request(Method::POST, "v1/auth/refresh")
            .json(&json!({ "refreshToken": token }));
        self.access_token = None;
        match data(request).await {
            Ok(grant) => self.accept_grant(grant).await.map(Some),
            Err(IdentityError::Unauthorized) => {
                self.clear_tokens()?;
                Ok(None)
            }
            Err(error) => Err(error),
        }
    }

    async fn authenticated(
        &mut self,
        method: Method,
        path: &str,
        update: Option<&ProfileUpdate>,
    ) -> Result<Response> {
        let mut request = self.request(method, path);
        if let Some(update) = update {
            request = request.json(update);
        }
        self.authenticated_request(request).await
    }

    async fn authenticated_request(&mut self, request: RequestBuilder) -> Result<Response> {
        if self.access_token.is_none() && self.refresh().await?.is_none() {
            return Err(IdentityError::Unauthorized);
        }
        // All commands hold the same session mutex, including through rotation.
        let first = authorized_request(
            request.try_clone().ok_or(IdentityError::Unavailable)?,
            self.access_token.as_deref(),
        )
        .await;
        if !matches!(&first, Err(IdentityError::Unauthorized)) {
            return first;
        }
        self.refresh().await?;
        let retried = authorized_request(request, self.access_token.as_deref()).await;
        if matches!(&retried, Err(IdentityError::Unauthorized)) {
            self.clear_tokens()?;
        }
        retried
    }
}

async fn send(request: RequestBuilder) -> Result<Response> {
    let response = request
        .send()
        .await
        .map_err(|_| IdentityError::Connection)?;
    match response.status() {
        status if status.is_success() => Ok(response),
        StatusCode::BAD_REQUEST | StatusCode::UNPROCESSABLE_ENTITY => {
            Err(IdentityError::InvalidInput)
        }
        StatusCode::UNAUTHORIZED => Err(IdentityError::Unauthorized),
        StatusCode::FORBIDDEN => Err(IdentityError::Forbidden),
        StatusCode::NOT_FOUND => Err(IdentityError::NotFound),
        StatusCode::CONFLICT => {
            #[derive(Deserialize)]
            struct ErrorEnvelope {
                error: ErrorCode,
            }
            #[derive(Deserialize)]
            struct ErrorCode {
                code: String,
            }
            match response.json::<ErrorEnvelope>().await {
                Ok(body) if body.error.code == "ACCOUNT_CHANGED" => {
                    Err(IdentityError::AccountChanged)
                }
                Ok(_) => Err(IdentityError::Conflict),
                Err(_) => Err(IdentityError::Unavailable),
            }
        }
        StatusCode::TOO_MANY_REQUESTS => Err(IdentityError::RateLimited),
        _ => Err(IdentityError::Unavailable),
    }
}

async fn parse<T: serde::de::DeserializeOwned>(response: Response) -> Result<T> {
    response
        .json::<Envelope<T>>()
        .await
        .map(|body| body.data)
        .map_err(|_| IdentityError::Unavailable)
}

async fn data<T: serde::de::DeserializeOwned>(request: RequestBuilder) -> Result<T> {
    parse(send(request).await?).await
}

async fn authorized_request(
    request: RequestBuilder,
    access_token: Option<&str>,
) -> Result<Response> {
    let token = access_token.ok_or(IdentityError::Unauthorized)?;
    send(request.bearer_auth(token)).await
}

#[tauri::command]
pub(crate) async fn restore_identity(identity: State<'_, Identity>) -> Result<Option<Account>> {
    let mut state = identity.0.lock().await;
    let session = state.as_mut().map_err(|error| *error)?;
    match session.authenticated(Method::GET, "v1/me", None).await {
        Ok(response) => parse(response).await.map(Some),
        Err(IdentityError::Unauthorized) => Ok(None),
        Err(error) => Err(error),
    }
}

#[tauri::command]
pub(crate) async fn authenticate_identity(
    identity: State<'_, Identity>,
    mode: AuthMode,
    email: String,
    password: String,
) -> Result<Account> {
    let mut state = identity.0.lock().await;
    let session = state.as_mut().map_err(|error| *error)?;
    session.login(mode, email, password).await
}

#[tauri::command]
pub(crate) async fn update_identity(
    identity: State<'_, Identity>,
    update: ProfileUpdate,
) -> Result<Account> {
    let mut state = identity.0.lock().await;
    let session = state.as_mut().map_err(|error| *error)?;
    let response = session
        .authenticated(Method::PATCH, "v1/me", Some(&update))
        .await?;
    parse(response).await
}

#[tauri::command]
pub(crate) async fn logout_identity(identity: State<'_, Identity>) -> Result<()> {
    let mut state = identity.0.lock().await;
    let session = state.as_mut().map_err(|error| *error)?;
    match session
        .authenticated(Method::POST, "v1/auth/logout", None)
        .await
    {
        Ok(_) | Err(IdentityError::Unauthorized) => session.clear_tokens(),
        Err(error) => Err(error),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn desktop_allows_https_origins_and_debug_loopback_only() {
        assert!(api_origin("https://api.example.com", false).is_ok());
        assert!(api_origin("http://127.0.0.1:3001", true).is_ok());
        assert!(api_origin("http://[::1]:3001", true).is_ok());
        for invalid in [
            "http://127.0.0.1:3001",
            "https://api.example.com/path",
            "https://api.example.com/?q=a",
            "https://api.example.com/#fragment",
            "https://user:secret@api.example.com",
        ] {
            assert_eq!(
                api_origin(invalid, false),
                Err(IdentityError::Configuration)
            );
        }
        assert_eq!(
            api_origin("http://127.0.0.1.example.com", true),
            Err(IdentityError::Configuration)
        );
    }
}
