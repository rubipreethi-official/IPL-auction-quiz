import dotenv from "dotenv";
import path from "node:path";
import argon2 from "argon2";
import { PrismaClient } from "../src/generated/client/index.js";
import { PrismaPg } from "@prisma/adapter-pg";

dotenv.config({ path: path.resolve(import.meta.dirname, "../../../.env") });
dotenv.config();

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  throw new Error("DATABASE_URL must be set before running seed.");
}

const seedEmail = (process.env.SEED_ADMIN_EMAIL ?? "admin@iplquiz.local").trim().toLowerCase();
const seedPassword = process.env.SEED_ADMIN_PASSWORD ?? "ChangeMe123!";

const adapter = new PrismaPg({ connectionString: databaseUrl });
const prisma = new PrismaClient({ adapter });

const DEMO_QUIZ_ID = "00000000-0000-4000-8000-000000000001";

const SAMPLE_QUESTIONS = [
  {
    orderIndex: 0,
    type: "MCQ" as const,
    prompt: "[FACT-CHECK] In which year was the very first IPL player auction held?",
    imageUrl: null,
    options: ["2007", "2008", "2009", "2010"],
    correctAnswer: { kind: "OPTION_INDEX", index: 1 },
    durationSec: 30,
    basePoints: 1000,
    isPowerplay: false,
    explanation:
      "[FACT-CHECK] The inaugural IPL player auction took place in February 2008 ahead of the first season.",
  },
  {
    orderIndex: 1,
    type: "MCQ" as const,
    prompt: "[FACT-CHECK] What does the 'Right to Match' (RTM) card allow a franchise to do at an IPL auction?",
    imageUrl: null,
    options: [
      "Increase their auction purse mid-round",
      "Match the highest winning bid to retain a former squad player",
      "Swap two overseas players after the auction",
      "Block another team from bidding for one round",
    ],
    correctAnswer: { kind: "OPTION_INDEX", index: 1 },
    durationSec: 30,
    basePoints: 1000,
    isPowerplay: false,
    explanation:
      "[FACT-CHECK] The RTM card lets a player's previous franchise match the final winning bid after bidding closes.",
  },
  {
    orderIndex: 2,
    type: "TRUE_FALSE" as const,
    prompt:
      "[FACT-CHECK] True or False: During an IPL match, a maximum of four overseas players are allowed in a team's playing XI.",
    imageUrl: null,
    options: ["True", "False"],
    correctAnswer: { kind: "BOOLEAN", value: true },
    durationSec: 30,
    basePoints: 1000,
    isPowerplay: false,
    explanation:
      "[FACT-CHECK] Standard IPL playing conditions cap overseas players in the playing XI at four.",
  },
  {
    orderIndex: 3,
    type: "GUESS_PRICE" as const,
    prompt:
      "[FACT-CHECK] Guess the approximate record auction price (in INR Crores) fetched by Rishabh Pant in the IPL 2025 mega auction.",
    imageUrl: null,
    options: [],
    correctAnswer: {
      kind: "PRICE",
      target: 27,
      unit: "Cr",
      toleranceRatio: 0.25,
    },
    durationSec: 30,
    basePoints: 1000,
    isPowerplay: true,
    explanation:
      "[FACT-CHECK] Rishabh Pant became the highest-ever IPL auction buy at INR 27 Cr in November 2024 for IPL 2025.",
  },
  {
    orderIndex: 4,
    type: "MCQ" as const,
    prompt: "[FACT-CHECK] Which cap is awarded to the highest run-scorer of an IPL season?",
    imageUrl: null,
    options: ["Purple Cap", "Orange Cap", "Gold Cap", "Emerald Cap"],
    correctAnswer: { kind: "OPTION_INDEX", index: 1 },
    durationSec: 30,
    basePoints: 1000,
    isPowerplay: false,
    explanation:
      "[FACT-CHECK] The Orange Cap is worn by the leading run-scorer, while the Purple Cap goes to the leading wicket-taker.",
  },
  {
    orderIndex: 5,
    type: "MCQ" as const,
    prompt: "[FACT-CHECK] In IPL Powerplay overs (overs 1 to 6), how many fielders are permitted outside the 30-yard circle?",
    imageUrl: null,
    options: ["Maximum 2", "Maximum 3", "Maximum 4", "Maximum 5"],
    correctAnswer: { kind: "OPTION_INDEX", index: 0 },
    durationSec: 30,
    basePoints: 1000,
    isPowerplay: false,
    explanation:
      "[FACT-CHECK] Only two fielders are allowed outside the 30-yard inner circle during the 6-over Powerplay.",
  },
  {
    orderIndex: 6,
    type: "IMAGE" as const,
    prompt:
      "[FACT-CHECK] Look at this fielding ring diagram: what is the radius of the inner fielding restriction circle in T20 cricket?",
    imageUrl: "https://example.invalid/assets/pitch-diagram-placeholder.svg",
    options: ["20 yards", "25 yards", "30 yards", "35 yards"],
    correctAnswer: { kind: "OPTION_INDEX", index: 2 },
    durationSec: 30,
    basePoints: 1000,
    isPowerplay: false,
    explanation:
      "[FACT-CHECK] Replace the placeholder diagram URL with your local quiz diagram asset. The standard T20 inner circle is 30 yards.",
  },
  {
    orderIndex: 7,
    type: "TRUE_FALSE" as const,
    prompt:
      "[FACT-CHECK] True or False: An 'Accelerated Auction' round happens after the initial marquee and capped sets to speed through remaining unsold/nominated players.",
    imageUrl: null,
    options: ["True", "False"],
    correctAnswer: { kind: "BOOLEAN", value: true },
    durationSec: 30,
    basePoints: 1000,
    isPowerplay: false,
    explanation:
      "[FACT-CHECK] Franchises submit shortlists of remaining players for the accelerated round on Day 2 of mega auctions.",
  },
  {
    orderIndex: 8,
    type: "GUESS_PRICE" as const,
    prompt:
      "[FACT-CHECK] Guess the approximate base price (in INR Crores) of the highest marquee bracket for capped players in recent IPL auctions.",
    imageUrl: null,
    options: [],
    correctAnswer: {
      kind: "PRICE",
      target: 2,
      unit: "Cr",
      toleranceRatio: 0.25,
    },
    durationSec: 30,
    basePoints: 1000,
    isPowerplay: false,
    explanation:
      "[FACT-CHECK] The top reserve/base price bracket for capped players in recent IPL auctions is INR 2 Crore.",
  },
  {
    orderIndex: 9,
    type: "MCQ" as const,
    prompt: "[FACT-CHECK] Under standard IPL auction rules, what is the maximum squad size a franchise may assemble?",
    imageUrl: null,
    options: ["18 players", "22 players", "25 players", "30 players"],
    correctAnswer: { kind: "OPTION_INDEX", index: 2 },
    durationSec: 30,
    basePoints: 1000,
    isPowerplay: true,
    explanation:
      "[FACT-CHECK] Franchises must maintain between 18 and 25 players in their squad.",
  },
];

async function main() {
  const passwordHash = await argon2.hash(seedPassword);

  const existingByEmail = await prisma.admin.findUnique({ where: { email: seedEmail } });
  let admin;
  if (existingByEmail) {
    admin = await prisma.admin.update({
      where: { id: existingByEmail.id },
      data: { passwordHash },
    });
  } else {
    const existingAdmins = await prisma.admin.findMany({ orderBy: { createdAt: "asc" }, take: 2 });
    if (existingAdmins.length === 1 && existingAdmins[0]) {
      admin = await prisma.admin.update({
        where: { id: existingAdmins[0].id },
        data: { email: seedEmail, passwordHash },
      });
    } else {
      admin = await prisma.admin.create({
        data: { email: seedEmail, passwordHash },
      });
    }
  }

  await prisma.quiz.upsert({
    where: { id: DEMO_QUIZ_ID },
    update: {},
    create: {
      id: DEMO_QUIZ_ID,
      title: "IPL Auction Night — Sample Trivia [FACT-CHECK]",
      description:
        "10 sample cricket & auction trivia questions. Marked [FACT-CHECK] for host review before going live.",
      createdById: admin.id,
      questions: {
        create: SAMPLE_QUESTIONS,
      },
    },
  });

  console.info(`Seeded admin (${admin.email}) and sample 10-question quiz.`);
}

main()
  .catch((err) => {
    console.error("Seed failed:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
