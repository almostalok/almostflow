# Data model outline

## 2. Global database conventions

Every user-owned entity should follow these conventions where applicable:

| Field              | Type                 | Purpose                |
| ------------------ | -------------------- | ---------------------- |
| `id`               | UUID                 | Stable identifier      |
| `user_id`          | UUID                 | Ownership              |
| `created_at`       | timestamptz          | Creation time          |
| `updated_at`       | timestamptz          | Last modification      |
| `deleted_at`       | timestamptz nullable | Soft deletion          |
| `version`          | bigint               | Optimistic concurrency |
| `origin_device_id` | UUID nullable        | Change attribution     |

Additional rules:

- Store timestamps in UTC and retain IANA timezones where scheduling semantics require them.
- Use database constraints for referential integrity and unique relationships.
- Store measurements in explicit canonical units.
- Use decimal/numeric types for precise nutrition and body measurements.
- Avoid storing derived completion percentages as independent sources of truth.
- Index user ownership, frequently queried dates and synchronization versions.
- Never use a client-provided `user_id` as proof of ownership.

## 3. Identity and personalization schema

| Table                      | Important columns                                                  |
| -------------------------- | ------------------------------------------------------------------ |
| `users`                    | id, email, display_name, avatar_key, timezone, locale, status      |
| `auth_identities`          | id, user_id, provider, provider_subject                            |
| `sessions`                 | id, user_id, device_id, refresh_token_hash, expires_at, revoked_at |
| `devices`                  | id, user_id, platform, device_name, last_seen_at, push_token       |
| `user_preferences`         | user_id, theme, date_format, time_format, units, week_start        |
| `module_preferences`       | id, user_id, module_key, visible, sort_order                       |
| `widget_layouts`           | id, user_id, platform_class, widget_key, layout_json               |
| `notification_preferences` | id, user_id, channel, category, enabled, quiet_hours               |
| `consent_records`          | id, user_id, purpose, granted_at, revoked_at, policy_version       |

Important uniqueness rules include normalized email, provider plus provider subject, and one module preference per user/module.

## 4. Planning and execution schema

| Table               | Important columns                                                                                     |
| ------------------- | ----------------------------------------------------------------------------------------------------- |
| `calendar_sources`  | id, user_id, provider, external_calendar_id, color, sync_state                                        |
| `calendar_events`   | id, user_id, source_id, external_id, title, start_at, end_at, timezone, recurrence_rule               |
| `event_exceptions`  | id, event_id, original_start_at, override_data, cancelled                                             |
| `projects`          | id, user_id, title, description, status, target_at                                                    |
| `milestones`        | id, project_id, title, target_at, completed_at, sort_order                                            |
| `tasks`             | id, user_id, project_id, title, description, status, priority, due_at, scheduled_start, scheduled_end |
| `subtasks`          | id, task_id, title, completed_at, sort_order                                                          |
| `task_recurrences`  | id, task_id, rule, timezone, next_occurrence_at                                                       |
| `task_occurrences`  | id, task_id, occurrence_key, scheduled_for, status, completed_at                                      |
| `habits`            | id, user_id, name, measurement_type, target_value, target_unit, archived_at                           |
| `habit_schedules`   | id, habit_id, frequency_rule, timezone, effective_from                                                |
| `habit_occurrences` | id, habit_id, occurrence_key, scheduled_date, value, status, logged_at                                |
| `focus_sessions`    | id, user_id, task_id, started_at, ended_at, duration_seconds, status                                  |
| `daily_plans`       | id, user_id, local_date, timezone, status, approved_at                                                |
| `daily_plan_items`  | id, daily_plan_id, task_id, position, planned_minutes, time_block_id                                  |

A task and its calendar time block must remain separate entities connected through a relationship. Moving a time block should not silently change task completion.

Night-before planning is modeled as a persistent daily plan with draft and approved states, rather than an ephemeral AI response.

## 5. Goals and analytics schema

| Table                 | Important columns                                                            |
| --------------------- | ---------------------------------------------------------------------------- |
| `goals`               | id, user_id, title, category, target_type, target_value, target_date, status |
| `goal_milestones`     | id, goal_id, title, target_value, completed_at                               |
| `goal_links`          | id, goal_id, linked_type, linked_id, contribution_rule                       |
| `goal_measurements`   | id, goal_id, recorded_at, value, source_type                                 |
| `activity_events`     | id, user_id, event_type, entity_type, entity_id, occurred_at                 |
| `analytics_snapshots` | id, user_id, metric_key, period_start, period_end, value                     |

Goal links require validated entity ownership and type-specific constraints. A generic polymorphic reference must not be treated as sufficient referential integrity by itself.

Analytics snapshots are derived and rebuildable. The underlying activity and domain records remain authoritative.

## 6. Health schema

| Table                       | Important columns                                                         |
| --------------------------- | ------------------------------------------------------------------------- |
| `exercise_catalog`          | id, name, category, equipment, muscle_groups                              |
| `workout_plans`             | id, user_id, title, description                                           |
| `workout_plan_exercises`    | id, plan_id, exercise_id, sort_order, target_sets, target_reps            |
| `workout_sessions`          | id, user_id, plan_id, started_at, ended_at, status                        |
| `workout_session_exercises` | id, session_id, exercise_id, sort_order                                   |
| `workout_sets`              | id, session_exercise_id, reps, weight_kg, duration_seconds, completed_at  |
| `foods`                     | id, user_id nullable, name, serving_quantity, serving_unit, source        |
| `food_nutrients`            | id, food_id, nutrient_key, amount_per_serving, unit                       |
| `meal_entries`              | id, user_id, local_date, meal_type, logged_at                             |
| `meal_items`                | id, meal_entry_id, food_id, quantity, unit                                |
| `nutrition_targets`         | id, user_id, effective_from, calories, protein_g, carbs_g, fat_g, fibre_g |
| `water_logs`                | id, user_id, quantity_ml, logged_at                                       |
| `sleep_logs`                | id, user_id, started_at, ended_at, source                                 |
| `body_measurements`         | id, user_id, measurement_type, value, unit, measured_at                   |
| `health_data_sources`       | id, user_id, provider, authorization_state, last_sync_at                  |

Food entries should retain a nutrient snapshot when logged, so historical nutrition totals do not change unexpectedly when a food catalog entry is edited.

Health integrations must support provenance and duplicate detection.

## 7. Knowledge, communications and AI schema

| Domain           | Tables                                                                     |
| ---------------- | -------------------------------------------------------------------------- |
| Notes            | `notes`, `note_versions`, `collections`, `collection_notes`, `attachments` |
| Integrations     | `integration_accounts`, `integration_scopes`, `integration_sync_cursors`   |
| Communications   | `message_threads`, `messages`, `message_drafts`, `follow_ups`              |
| AI conversations | `ai_conversations`, `ai_messages`, `ai_context_grants`                     |
| AI execution     | `agent_runs`, `agent_steps`, `agent_approvals`, `agent_tool_results`       |
| AI memory        | `ai_memory_items`, `ai_memory_preferences`                                 |
| Audit            | `audit_events`, `security_events`                                          |

Provider tokens must not be stored in plaintext application records. Store encrypted credentials using managed key infrastructure and enforce access through a dedicated integration service.

Before implementation, specify Prisma relations, constraints, indexes, migrations and local schema evolution per feature.
