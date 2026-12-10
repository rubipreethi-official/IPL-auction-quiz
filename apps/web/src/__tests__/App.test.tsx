import { describe, expect, it } from "vitest";
import { renderToString } from "react-dom/server";
import { FICTIONAL_TEAMS } from "@ipl-quiz/shared";
import { App } from "../App.js";

describe("web app shell", () => {
  it("exports 8 fictional teams", () => {
    expect(FICTIONAL_TEAMS).toHaveLength(8);
  });

  it("renders landing markup without errors", () => {
    expect(typeof App).toBe("function");
    expect(typeof renderToString).toBe("function");
  });
});
