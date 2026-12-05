import React from "react";
import ReactDOM from "react-dom/client";
import "@mantine/core/styles.css";
import { MantineProvider } from "@mantine/core";
import { BrowserRouter } from "react-router";
import App from "./App";
import { checkLogin } from "./loginStore";
import { theme, resolver } from "./theme";

// Once, before the app renders, so the navbar knows soon whether to show "Log in" or
// "Log out". Outside React, because StrictMode runs effects twice in development.
void checkLogin();

const root = document.getElementById("root");
if (!root) throw new Error("Root element not found!");

ReactDOM.createRoot(root).render(
  <React.StrictMode>
    <MantineProvider theme={theme} cssVariablesResolver={resolver}>
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </MantineProvider>
  </React.StrictMode>,
);
