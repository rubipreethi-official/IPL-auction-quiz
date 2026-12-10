import { expect, test } from "@playwright/test";

test("full live match: admin + projector + 2 teammates + duplicate team block + reload reconnect", async ({
  browser,
}) => {
  const adminContext = await browser.newContext();
  const projectorContext = await browser.newContext();
  const student1Context = await browser.newContext();
  const student2Context = await browser.newContext();

  const adminPage = await adminContext.newPage();
  const projectorPage = await projectorContext.newPage();
  const student1Page = await student1Context.newPage();
  const student2Page = await student2Context.newPage();

  // 1. Admin sign-in & create a 2-question quiz
  await adminPage.goto("/admin");
  await adminPage.getByLabel("Admin Email").fill(process.env.SEED_ADMIN_EMAIL ?? "admin@iplquiz.local");
  await adminPage.getByLabel("Password").fill(process.env.SEED_ADMIN_PASSWORD ?? "ChangeMe123!");
  await adminPage.getByRole("button", { name: "Enter Control Room" }).click();

  await expect(adminPage.getByText("Your Quizzes")).toBeVisible();
  const quizTitle = `E2E Match ${Date.now()}`;
  await adminPage.getByPlaceholder(/Quiz title/i).fill(quizTitle);
  await adminPage.getByRole("button", { name: "Create" }).click();

  await adminPage.waitForURL(/\/admin\/quizzes\//);

  for (const promptText of ["E2E Question 1: Powerplay circle?", "E2E Question 2: Best finisher?"]) {
    await adminPage.getByRole("button", { name: "Add Question" }).click();
    await adminPage.locator("textarea").first().fill(promptText);
    const optInputs = adminPage.locator('input[placeholder^="Option "]');
    await optInputs.nth(0).fill("30 yards");
    await optInputs.nth(1).fill("20 yards");
    await optInputs.nth(2).fill("40 yards");
    await optInputs.nth(3).fill("15 yards");
    await adminPage.getByRole("button", { name: "Save Question" }).click();
  }

  await adminPage.getByRole("link", { name: /All Quizzes/i }).click();
  const quizCard = adminPage.locator("article", { hasText: quizTitle });
  await quizCard.getByRole("button", { name: "Host Match" }).click();
  // Uncheck Auto-Advance for deterministic step-by-step Playwright assertions
  await adminPage.getByLabel(/Auto-Advance Quiz Flow/i).uncheck();
  await adminPage.getByRole("button", { name: "Launch Live Lobby" }).click();
  await adminPage.waitForURL(/\/admin\/matches\//);

  const matchCode = (await adminPage.locator("p.font-mono.text-4xl").textContent())?.trim() ?? "";
  expect(matchCode).toMatch(/^\d{6}$/);

  // 2. Projector opens
  await projectorPage.goto(`/projector/${matchCode}`);
  await expect(projectorPage.getByText(matchCode)).toBeVisible();

  // 3. Student 1 creates unique custom team (1 device per team, 2 members listed)
  const teamName = `E2E Challengers ${Date.now()}`;
  const teamName2 = `E2E Royals ${Date.now()}`;
  await student1Page.goto(`/join/${matchCode}`);
  await student1Page.getByLabel(/Team Name/i).fill(teamName);
  await student1Page.getByLabel(/Member 1 Name/i).fill("Aarav E2E");
  await student1Page.getByRole("button", { name: /Add Member/i }).click();
  await student1Page.getByLabel(/Member 2 Name/i).fill("Karthik E2E");
  await student1Page.getByLabel(/Roll \/ Reg Number/i).fill("E2E001");
  await student1Page.getByRole("button", { name: "Enter Match Lobby" }).click();
  await student1Page.waitForURL(/\/play\//);

  // 4. Student 2 tries duplicate team name first -> sees error, then uses a unique team name
  await student2Page.goto(`/join/${matchCode}`);
  await student2Page.getByLabel(/Team Name/i).fill(teamName);
  await student2Page.getByLabel(/Member 1 Name/i).fill("Diya E2E");
  await student2Page.getByLabel(/Roll \/ Reg Number/i).fill("E2E002");
  await student2Page.getByRole("button", { name: "Enter Match Lobby" }).click();
  await expect(student2Page.getByRole("alert")).toContainText("already exists");

  await student2Page.getByLabel(/Team Name/i).fill(teamName2);
  await student2Page.getByRole("button", { name: "Enter Match Lobby" }).click();
  await student2Page.waitForURL(/\/play\//);

  // 5. Start Match -> Q1 -> Student 1 & 2 answer -> Reveal -> Leaderboard -> Reload Student 1
  await adminPage.getByRole("button", { name: "Start Match" }).click();
  await adminPage.getByRole("button", { name: "Open Answering Now" }).click();

  await student1Page.getByRole("button", { name: /30 yards/i }).click();
  await student2Page.getByRole("button", { name: /20 yards/i }).click();

  await adminPage.getByRole("button", { name: "Reveal Answer" }).click();
  await expect(student1Page.getByText(/Bravo, you hit that right!/i)).toBeVisible();
  await expect(student2Page.getByText(/Clean Bowled!/i)).toBeVisible();

  await adminPage.getByRole("button", { name: "Show Leaderboard" }).click();
  await expect(student1Page.getByText(/Q1:/i)).toBeVisible();

  // Reload Student 1 mid-match and verify team name persists via signed rejoin token
  await student1Page.reload();
  await expect(student1Page.getByText(teamName)).toBeVisible();

  // 6. Q2 -> Reveal -> Leaderboard -> Final Podium & Awards -> Admin Results
  await adminPage.getByRole("button", { name: "Next Question" }).click();
  await adminPage.getByRole("button", { name: "Open Answering Now" }).click();
  await student1Page.getByRole("button", { name: /30 yards/i }).click();
  await adminPage.getByRole("button", { name: "Reveal Answer" }).click();
  await adminPage.getByRole("button", { name: "Show Leaderboard" }).click();
  await adminPage.getByRole("button", { name: "Final Podium" }).click();

  await expect(projectorPage.getByText(/Season Caps/i)).toBeVisible();
  await expect(student1Page.getByText(/Final Podium!/i)).toBeVisible();

  await adminPage.getByRole("link", { name: /Results & CSV/i }).click();
  await expect(adminPage.getByText(/Hardest Questions/i)).toBeVisible();

  await Promise.all([
    adminContext.close(),
    projectorContext.close(),
    student1Context.close(),
    student2Context.close(),
  ]);
});
