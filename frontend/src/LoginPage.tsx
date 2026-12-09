import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  Anchor,
  Button,
  Group,
  PasswordInput,
  Stack,
  Text,
  Title,
  useMatches,
} from "@mantine/core";
import { IconEye, IconEyeOff } from "@tabler/icons-react";
import { Link, Navigate, useNavigate } from "react-router";
import { isNotLoggedIn } from "./api";
import { ErrorIcon } from "./ErrorMessage";
import { useReturnPath } from "./loginReturn";
import { logIn, useLoginState } from "./loginStore";
import { ROUTES } from "./routes";
import {
  BACKEND_DOWN_HINT,
  LOG_IN,
  RUN_LIBRARY,
  WRONG_LOGIN_KEY,
} from "./text";
import { MUTED_COLOR, NAV_ICON, WEIGHT } from "./theme";
import classes from "./LoginPage.module.css";

// The poster's QR code opens this page as /login#key=<key>. The part after "#" never
// reaches a server, so the key isn't written to any access log.
const KEY_IN_ADDRESS = "#key=";

// The card's sizes: Mantine's steps on a phone, one step larger from sm, where a laptop has
// room and reads from further away.
const SIZES = {
  title: { base: "h2", sm: "h1" },
  text: { base: "sm", sm: "lg" },
  footer: { base: "sm", sm: "md" },
  control: { base: "md", sm: "lg" },
} as const;

// The login key in the address, or null if there is none. Taken out of the address at once,
// so it isn't kept in the browser's history, a bookmark or a shared link.
function takeKeyFromAddress(): string | null {
  const { hash, pathname, search } = window.location;
  if (!hash.startsWith(KEY_IN_ADDRESS)) return null;
  window.history.replaceState(window.history.state, "", pathname + search);
  try {
    return decodeURIComponent(hash.slice(KEY_IN_ADDRESS.length));
  } catch {
    // A broken %-escape: sent as a wrong key, so the page shows the error, not a crash.
    return "";
  }
}

// Logging in with the shared demo login key (#36): typed here, or carried in the poster's
// QR code. Reading runs needs no login, only importing them.
export function LoginPage() {
  const navigate = useNavigate();
  const returnPath = useReturnPath();
  const loginState = useLoginState();
  const [key, setKey] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const keyField = useRef<HTMLInputElement>(null);
  // Read on the first render, not after it, so the field and buttons never change size
  // once shown (§4 CLS).
  const controlSize = useMatches(SIZES.control, {
    getInitialValueInEffect: false,
  });

  async function send(keyToSend: string) {
    setSending(true);
    setError(null);
    try {
      await logIn(keyToSend);
      navigate(returnPath, { replace: true });
    } catch (e) {
      setError(
        isNotLoggedIn(e)
          ? WRONG_LOGIN_KEY
          : `You could not be logged in. ${BACKEND_DOWN_HINT}`,
      );
      // Back to the field, so a screen reader reads the error the field points to.
      keyField.current?.focus();
      // Only after a failed login: after one that worked, the page never shows again
      // before the navigation to returnPath lands (#64).
      setSending(false);
    }
  }

  // The QR code's key, sent at once. StrictMode runs this twice in development; the second
  // time the address no longer has the key, so it is sent only once.
  useEffect(() => {
    const keyFromAddress = takeKeyFromAddress();
    if (keyFromAddress !== null) void send(keyFromAddress);
    // Only when the page opens: send is a new function on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    void send(key);
  }

  // Already logged in (a bookmark, the back button): back to the page the login link came
  // from, or the run library, as there is nothing to do here. replace keeps this page out of
  // the history, so Back doesn't return to it. Not while a key is on its way: that login
  // leads back to returnPath itself.
  if (loginState === "logged-in" && !sending) {
    return <Navigate to={returnPath} replace />;
  }

  return (
    <Stack align="center" className={classes.page}>
      {/* Hidden until the first login check answers, so a visitor who is already logged
          in never sees the form before leaving it. */}
      <div
        className={classes.frame}
        data-checking={loginState === "checking" || undefined}
      >
        <div className={classes.card}>
          {/* The heading first and largest, the explanation dimmed under it (§2 visual
              hierarchy). */}
          <Stack gap="xs" ta="center" mb="lg">
            <Title order={1} fz={SIZES.title} fw={WEIGHT.strong}>
              {LOG_IN}
            </Title>
            <Text c="dimmed" fz={SIZES.text}>
              To import runs from the datasets or your own files.
            </Text>
          </Stack>
          <Stack component="form" onSubmit={handleSubmit} gap="md">
            {/* A visible label, not only a placeholder, which disappears while typing
                (§1). The error sits under the field with an icon, so it never relies on
                colour alone (§1, §2 error messages); Mantine points the field to it with
                aria-describedby. */}
            <PasswordInput
              ref={keyField}
              label="Login key"
              description="On the poster, or from the team"
              value={key}
              onChange={(event) => setKey(event.currentTarget.value)}
              // The eye in the app's icon size, stroke and muted colour, like every other
              // icon. Mantine leaves the toggle out of the Tab order; tabIndex 0 puts it back,
              // so a keyboard can show the key too (§1 keyboard).
              visibilityToggleIcon={({ reveal }) =>
                reveal ? (
                  <IconEyeOff {...NAV_ICON} color={MUTED_COLOR} aria-hidden />
                ) : (
                  <IconEye {...NAV_ICON} color={MUTED_COLOR} aria-hidden />
                )
              }
              visibilityToggleButtonProps={{
                "aria-label": "Show the login key",
                tabIndex: 0,
              }}
              error={
                error && (
                  <Group gap="xs" wrap="nowrap" align="flex-start">
                    <ErrorIcon />
                    {error}
                  </Group>
                )
              }
              // The only field, so no asterisk marks it out; required still stops an empty
              // submit.
              required
              withAsterisk={false}
              autoComplete="current-password"
              size={controlSize}
            />
            {/* 42 px tall at size md, near Apple's 44 pt (§1 targets), and as wide as the
                field, so the one action reads as the end of the form. */}
            <Button
              type="submit"
              loading={sending}
              fullWidth
              size={controlSize}
            >
              {LOG_IN}
            </Button>
          </Stack>
        </div>
        {/* Reading needs no login, so the way out is always there (§2 Nielsen: user
            control). */}
        <Text c="dimmed" fz={SIZES.footer} className={classes.footer}>
          Just looking?{" "}
          <Anchor component={Link} to={ROUTES.runs} fw={WEIGHT.medium} inherit>
            Browse the {RUN_LIBRARY}
          </Anchor>
        </Text>
      </div>
    </Stack>
  );
}
