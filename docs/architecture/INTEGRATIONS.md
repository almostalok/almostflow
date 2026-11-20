# Integrations

## 17. Integration architecture

External providers will be accessed through adapters.

```text
Integration Service
  ├── Google Calendar Adapter
  ├── Gmail Adapter
  ├── Apple Health Adapter (native bridge)
  ├── Android Health Connect Adapter
  ├── Notification Adapter
  └── Future Provider Adapters
```

Each adapter needs a capability declaration, OAuth/permission flow where applicable, synchronization cursor, rate-limit handling, retry policy, disconnect behavior and provider-specific error mapping.

## 18. Integration feasibility

| Integration           | Approach                                                    |
| --------------------- | ----------------------------------------------------------- |
| Google Calendar       | OAuth + Calendar API                                        |
| Gmail                 | OAuth + Gmail API                                           |
| Apple Health          | HealthKit through supported iOS native integration          |
| Android health        | Health Connect through supported Android integration        |
| WhatsApp personal     | No unrestricted official personal-inbox integration assumed |
| WhatsApp Business     | Evaluate official Business Platform and eligibility         |
| Android SMS           | Restricted; requires policy and permission feasibility      |
| iOS SMS               | No general third-party inbox access assumed                 |
| Push notifications    | Platform-specific push services                             |
| Desktop notifications | Tauri/native OS integration                                 |

Health and communication integrations should be feature-gated until permissions, provider policies and platform limitations are validated.

Before enabling a provider, confirm eligibility, minimum scopes, consent, revocation and sync behavior.
