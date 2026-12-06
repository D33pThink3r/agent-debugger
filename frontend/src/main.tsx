import React from "react";
import ReactDOM from "react-dom/client";
import "@mantine/core/styles.css";
import { MantineProvider } from "@mantine/core";
import { BrowserRouter } from "react-router";
import App from "./App";
import { checkLogin } from "./loginStore";
import { RunListProvider } from "./runList";
import { theme, resolver } from "./theme";

// Outside React, because StrictMode runs effects twice in development.
void checkLogin();

const root = document.getElementById("root");
if (!root) throw new Error("Root element not found!");

ReactDOM.createRoot(root).render(
  <React.StrictMode>
    <MantineProvider theme={theme} cssVariablesResolver={resolver}>
      <BrowserRouter>
        <RunListProvider>
          <App />
        </RunListProvider>
      </BrowserRouter>
    </MantineProvider>
  </React.StrictMode>,
);
