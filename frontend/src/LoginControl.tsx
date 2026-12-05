import { useState } from "react";
import { Anchor } from "@mantine/core";
import { NavLink } from "react-router";
import { useReturnState } from "./loginReturn";
import { logOut, useLoginState } from "./loginStore";
import { NAV_LINK_PROPS } from "./navLink";
import { ROUTES } from "./routes";
import { LOG_IN, LOG_OUT } from "./text";

// The navbar's login control: "Log in", a link to the login page, or "Log out", a button
// (§1 semantics: a link goes somewhere, a button does something). Both look like the
// navbar's other links (§2 Nielsen: consistency). Nothing while the first check is on its
// way, so a logged-in visitor never sees "Log in" flash; it is the navbar's last item, so
// appearing moves nothing else (§4 CLS).
export function LoginControl() {
  const loginState = useLoginState();
  const returnState = useReturnState();
  const [loggingOut, setLoggingOut] = useState(false);

  async function handleLogOut() {
    setLoggingOut(true);
    try {
      await logOut();
    } catch {
      // The backend couldn't be reached: still logged in, so "Log out" stays to try again.
    } finally {
      setLoggingOut(false);
    }
  }

  if (loginState === "checking") return null;

  if (loginState === "logged-out") {
    // The login page leads back here afterwards (loginReturn.ts).
    return (
      <Anchor
        component={NavLink}
        to={ROUTES.login}
        state={returnState}
        end
        {...NAV_LINK_PROPS}
      >
        {LOG_IN}
      </Anchor>
    );
  }

  return (
    <Anchor
      component="button"
      type="button"
      onClick={() => void handleLogOut()}
      disabled={loggingOut}
      {...NAV_LINK_PROPS}
    >
      {LOG_OUT}
    </Anchor>
  );
}
