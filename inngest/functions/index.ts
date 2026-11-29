import { demoProgress } from "./demo-progress";
import { sendDigests } from "./digest";
import { addExternalJobFn } from "./external-job";
import { harvestDaily, harvestProcess, harvestTick } from "./harvester";
import { careerFit, learningRoadmap, marketPulse, scoreRubric, skillDemand } from "./insights";
import { crawlBoards, extractRequirements, matchUser, pollAggregators, processIngested } from "./jobs";
import { writeLetters } from "./letters";
import { prepareInterview } from "./interview";
import { parseResume } from "./parse-resume";
import { salaryCheckFn } from "./salary";
import { tailorResume } from "./tailor";

export const functions = [
  demoProgress,
  parseResume,
  scoreRubric,
  marketPulse,
  careerFit,
  skillDemand,
  learningRoadmap,
  crawlBoards,
  pollAggregators,
  processIngested,
  matchUser,
  extractRequirements,
  tailorResume,
  addExternalJobFn,
  writeLetters,
  salaryCheckFn,
  prepareInterview,
  sendDigests,
  harvestTick,
  harvestProcess,
  harvestDaily,
];
