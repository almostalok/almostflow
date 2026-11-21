use crate::identity::{Account, Identity, IdentityError};
use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use reqwest::Url;
use sha2::{Digest, Sha256};
use std::{sync::Mutex, time::Duration};
use tauri::{AppHandle, Manager, State};
use tauri_plugin_deep_link::DeepLinkExt;
use tauri_plugin_opener::OpenerExt;
use tokio::{sync::oneshot, time::timeout};

const CALLBACK_SCHEME: &str = "dev.almostflow.desktop";
const CALLBACK_HOST: &str = "google-callback";
const ATTEMPT_TIMEOUT: Duration = Duration::from_secs(600);

type Result<T> = std::result::Result<T, IdentityError>;

enum Callback {
    Code(String),
    Denied,
}

struct Attempt {
    state: String,
    callback: Option<oneshot::Sender<Callback>>,
}

struct GoogleFlow {
    enabled: bool,
    pending: Mutex<Option<Attempt>>,
}

struct ActiveAttempt<'a> {
    flow: &'a GoogleFlow,
    state: &'a str,
}

impl Drop for ActiveAttempt<'_> {
    fn drop(&mut self) {
        if let Ok(mut pending) = self.flow.pending.lock() {
            if pending
                .as_ref()
                .is_some_and(|entry| entry.state == self.state)
            {
                *pending = None;
            }
        }
    }
}

impl GoogleFlow {
    fn begin<'a>(
        &'a self,
        state: &'a str,
    ) -> Result<(ActiveAttempt<'a>, oneshot::Receiver<Callback>)> {
        let mut pending = self
            .pending
            .lock()
            .map_err(|_| IdentityError::Unavailable)?;
        if pending.is_some() {
            return Err(IdentityError::Unavailable);
        }
        let (send, receive) = oneshot::channel();
        *pending = Some(Attempt {
            state: state.to_owned(),
            callback: Some(send),
        });
        Ok((ActiveAttempt { flow: self, state }, receive))
    }

    fn complete(&self, url: &Url) {
        let Some((state, callback)) = parse_callback(url) else {
            return;
        };
        if let Ok(mut pending) = self.pending.lock() {
            if let Some(attempt) = pending.as_mut().filter(|entry| entry.state == state) {
                if let Some(sender) = attempt.callback.take() {
                    let _ = sender.send(callback);
                }
            }
        }
    }
}

fn random_token() -> Result<String> {
    let mut bytes = [0u8; 32];
    getrandom::fill(&mut bytes).map_err(|_| IdentityError::Unavailable)?;
    Ok(URL_SAFE_NO_PAD.encode(bytes))
}

fn parse_callback(url: &Url) -> Option<(String, Callback)> {
    if url.scheme() != CALLBACK_SCHEME
        || url.host_str() != Some(CALLBACK_HOST)
        || !url.path().is_empty()
        || !url.username().is_empty()
        || url.password().is_some()
        || url.port().is_some()
        || url.fragment().is_some()
    {
        return None;
    }
    let mut state = None;
    let mut callback = None;
    for (key, value) in url.query_pairs() {
        match key.as_ref() {
            "state" if state.is_none() && valid_token(&value) => state = Some(value.into_owned()),
            "code" if callback.is_none() && valid_token(&value) => {
                callback = Some(Callback::Code(value.into_owned()));
            }
            "error" if callback.is_none() && value == "google_failed" => {
                callback = Some(Callback::Denied);
            }
            _ => return None,
        }
    }
    Some((state?, callback?))
}

fn valid_token(value: &str) -> bool {
    value.len() == 43
        && URL_SAFE_NO_PAD
            .decode(value)
            .is_ok_and(|bytes| bytes.len() == 32)
}

fn google_url(value: &str) -> Result<Url> {
    let url = Url::parse(value).map_err(|_| IdentityError::GoogleFailed)?;
    if url.scheme() != "https"
        || url.host_str() != Some("accounts.google.com")
        || url.port().is_some()
        || !url.username().is_empty()
        || url.password().is_some()
        || url.fragment().is_some()
    {
        return Err(IdentityError::GoogleFailed);
    }
    Ok(url)
}

pub(crate) fn setup(app: &AppHandle) {
    let enabled = matches!(
        option_env!("ALMOSTFLOW_DESKTOP_GOOGLE_SIGN_IN"),
        Some("true")
    ) && cfg!(any(windows, target_os = "macos"));
    #[cfg(all(debug_assertions, windows))]
    let enabled = enabled && app.deep_link().register_all().is_ok();
    app.manage(GoogleFlow {
        enabled,
        pending: Mutex::new(None),
    });
    if enabled {
        let handle = app.clone();
        app.deep_link().on_open_url(move |event| {
            let flow = handle.state::<GoogleFlow>();
            for url in event.urls() {
                flow.complete(&url);
            }
        });
    }
}

#[tauri::command]
pub(crate) fn google_identity_available(app: AppHandle) -> bool {
    app.state::<GoogleFlow>().enabled
}

#[tauri::command]
pub(crate) async fn authenticate_google(
    app: AppHandle,
    identity: State<'_, Identity>,
) -> Result<Option<Account>> {
    let flow = app.state::<GoogleFlow>();
    if !flow.enabled {
        return Err(IdentityError::Configuration);
    }

    let verifier = random_token()?;
    let state = random_token()?;
    let challenge = URL_SAFE_NO_PAD.encode(Sha256::digest(verifier.as_bytes()));
    let (_attempt, mut callback) = flow.begin(&state)?;
    let authorization = tokio::select! {
        authorization = identity.google_authorization(&challenge, &state) => authorization?,
        _ = &mut callback => return Ok(None),
    };
    let url = google_url(&authorization)?;
    {
        let pending = flow
            .pending
            .lock()
            .map_err(|_| IdentityError::Unavailable)?;
        if !pending.as_ref().is_some_and(|entry| entry.state == state) {
            return Ok(None);
        }
        app.opener()
            .open_url(url.as_str(), None::<&str>)
            .map_err(|_| IdentityError::GoogleFailed)?;
    }

    match timeout(ATTEMPT_TIMEOUT, callback).await {
        Ok(Ok(Callback::Code(code))) => identity.google_redeem(&code, &verifier).await.map(Some),
        Ok(Ok(Callback::Denied)) => Err(IdentityError::GoogleFailed),
        Ok(Err(_)) => Ok(None),
        Err(_) => Err(IdentityError::GoogleExpired),
    }
}

#[tauri::command]
pub(crate) fn cancel_google_identity(app: AppHandle) -> Result<()> {
    let flow = app.state::<GoogleFlow>();
    let mut pending = flow
        .pending
        .lock()
        .map_err(|_| IdentityError::Unavailable)?;
    // After the callback is accepted, the redemption must run to completion.
    if pending
        .as_ref()
        .is_some_and(|entry| entry.callback.is_some())
    {
        *pending = None;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accepts_only_exact_callback_and_unique_parameters() {
        let state = URL_SAFE_NO_PAD.encode([0u8; 32]);
        let code = URL_SAFE_NO_PAD.encode([1u8; 32]);
        let url = Url::parse(&format!(
            "{CALLBACK_SCHEME}://{CALLBACK_HOST}?code={code}&state={state}"
        ))
        .unwrap();
        assert!(
            matches!(parse_callback(&url), Some((s, Callback::Code(c))) if s == state && c == code)
        );
        for invalid in [
            format!("https://{CALLBACK_HOST}?code={code}&state={state}"),
            format!("{CALLBACK_SCHEME}://other?code={code}&state={state}"),
            format!("{CALLBACK_SCHEME}://{CALLBACK_HOST}/?code={code}&state={state}"),
            format!("{CALLBACK_SCHEME}://{CALLBACK_HOST}?code={code}&state={state}&state={state}"),
            format!(
                "{CALLBACK_SCHEME}://{CALLBACK_HOST}?code={code}&state={state}&error=google_failed"
            ),
            format!("{CALLBACK_SCHEME}://{CALLBACK_HOST}?code=short&state={state}"),
        ] {
            assert!(parse_callback(&Url::parse(&invalid).unwrap()).is_none());
        }
        let denied =
            format!("{CALLBACK_SCHEME}://{CALLBACK_HOST}?error=google_failed&state={state}");
        assert!(matches!(
            parse_callback(&Url::parse(&denied).unwrap()),
            Some((_, Callback::Denied))
        ));
    }

    #[test]
    fn opens_only_google_accounts_https() {
        assert!(google_url("https://accounts.google.com/o/oauth2/v2/auth").is_ok());
        assert!(google_url("https://accounts.google.com.example.net/oauth").is_err());
        assert!(google_url("https://accounts.google.com@other.example/oauth").is_err());
        assert!(google_url("http://accounts.google.com/oauth").is_err());
        assert!(google_url("https://accounts.google.com:8181/oauth").is_err());
    }

    #[test]
    fn callback_is_bound_to_one_attempt_and_consumed_once() {
        let flow = GoogleFlow {
            enabled: true,
            pending: Mutex::new(None),
        };
        let token = URL_SAFE_NO_PAD.encode([2u8; 32]);
        let stranger = URL_SAFE_NO_PAD.encode([3u8; 32]);
        let (_active, mut receiver) = flow.begin(&token).unwrap();
        let denied = |state| {
            Url::parse(&format!(
                "{CALLBACK_SCHEME}://{CALLBACK_HOST}?error=google_failed&state={state}"
            ))
            .unwrap()
        };
        flow.complete(&denied(&stranger));
        assert!(matches!(
            receiver.try_recv(),
            Err(oneshot::error::TryRecvError::Empty)
        ));
        flow.complete(&denied(&token));
        flow.complete(&denied(&token));
        assert!(matches!(receiver.try_recv(), Ok(Callback::Denied)));
        assert!(flow.begin(&stranger).is_err());
    }
}
