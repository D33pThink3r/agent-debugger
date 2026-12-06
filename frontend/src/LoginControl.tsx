import { useState } from "react";
import { Anchor } from "@mantine/core";
import { NavLink } from "react-router";
import { useReturnState } from "./loginReturn";
import { logOut, useLoginState } from "./loginStore";
import { NAV_LINK_PROPS } from "./navLink";
import { ROUTES } from "./routes";
import { LOG_IN, LOG_OUT } from "./text";

// Nothing while the first check is on its way, so a logged-in visitor never sees "Log in"
// flash. It is the navbar's last item, so appearing moves nothing else.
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
