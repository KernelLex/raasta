import { demoProgress } from "./demo-progress";
import { addExternalJobFn } from "./external-job";
import { careerFit, marketPulse, scoreRubric } from "./insights";
import { crawlBoards, extractRequirements, matchUser, pollAggregators, processIngested } from "./jobs";
import { parseResume } from "./parse-resume";
import { tailorResume } from "./tailor";

export const functions = [
  demoProgress,
  parseResume,
  scoreRubric,
  marketPulse,
  careerFit,
  crawlBoards,
  pollAggregators,
  processIngested,
  matchUser,
  extractRequirements,
  tailorResume,
  addExternalJobFn,
];
