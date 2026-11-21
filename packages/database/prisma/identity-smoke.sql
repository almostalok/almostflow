BEGIN;

INSERT INTO "User" ("id", "email", "updatedAt")
VALUES
  ('00000000-0000-0000-0000-000000000001', 'one@example.com', now()),
  ('00000000-0000-0000-0000-000000000002', 'two@example.com', now());

INSERT INTO "Device" ("id", "userId", "platform")
VALUES ('00000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-000000000001', 'WEB');

INSERT INTO "Session" ("id", "deviceId", "userId", "expiresAt")
VALUES ('00000000-0000-0000-0000-000000000004', '00000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-000000000001', now() + interval '1 hour');

DO $$
BEGIN
  BEGIN
    INSERT INTO "Session" ("id", "deviceId", "userId", "expiresAt")
    VALUES ('00000000-0000-0000-0000-000000000005', '00000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-000000000002', now() + interval '1 hour');
    RAISE EXCEPTION 'cross-account device assignment was accepted';
  EXCEPTION WHEN foreign_key_violation THEN
    NULL;
  END;

  BEGIN
    INSERT INTO "User" ("id", "email", "updatedAt")
    VALUES ('00000000-0000-0000-0000-000000000006', 'one@example.com', now());
    RAISE EXCEPTION 'duplicate email was accepted';
  EXCEPTION WHEN unique_violation THEN
    NULL;
  END;
END
$$;

ROLLBACK;
