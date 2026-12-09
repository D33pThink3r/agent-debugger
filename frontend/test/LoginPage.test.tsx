// @vitest-environment jsdom
import { MantineProvider } from "@mantine/core";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { LoginPage } from "../src/LoginPage";
import { logIn, useLoginState, type LoginState } from "../src/loginStore";
import { ROUTES } from "../src/routes";
import { stubMatchMedia } from "./matchMedia";

vi.mock("../src/loginStore", () => ({
  useLoginState: vi.fn(),
  logIn: vi.fn(),
}));

// The login state the page reads; logIn turns it to logged-in, as the real store does.
let loginState: LoginState = "logged-out";

beforeEach(() => {
  stubMatchMedia(() => false);
  loginState = "logged-out";
  vi.mocked(useLoginState).mockImplementation(() => loginState);
  vi.mocked(logIn).mockImplementation(async () => {
    loginState = "logged-in";
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

// Shows the path the router ended on, outside the login page.
function Where() {
  const { pathname, search } = useLocation();
  return <p data-testid="where">{pathname + search}</p>;
}

function renderAt(entry: string | { pathname: string; state: unknown }) {
  return render(
    <MantineProvider>
      <MemoryRouter initialEntries={[entry]}>
        <Routes>
          <Route path={ROUTES.login} element={<LoginPage />} />
          <Route path="*" element={<Where />} />
        </Routes>
      </MemoryRouter>
    </MantineProvider>,
  );
}

it("returns to the page the login link came from, with its step", async () => {
  renderAt({
    pathname: ROUTES.login,
    state: { from: "/runs/1/graph?step=4" },
  });
  fireEvent.change(screen.getByLabelText("Login key"), {
    target: { value: "key" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Log in" }));
  await waitFor(() =>
    expect(screen.getByTestId("where").textContent).toBe(
      "/runs/1/graph?step=4",
    ),
  );
});

it("sends a visitor already logged in, with no page to return to, to the run library", () => {
  loginState = "logged-in";
  renderAt(ROUTES.login);
  expect(screen.getByTestId("where").textContent).toBe(ROUTES.runs);
});
