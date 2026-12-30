import { arabicQuestions } from "./arabic";
import { englishQuestions } from "./english";
import { mathQuestions } from "./math";
import type { SeedQuestion } from "./dsl";

/** The starting question bank, with stable keys so that seeding twice changes nothing. */
export function seedBank(): (SeedQuestion & { key: string })[] {
  const counters = new Map<string, number>();
  return [...englishQuestions(), ...arabicQuestions(), ...mathQuestions()].map((q) => {
    const n = (counters.get(q.topic) ?? 0) + 1;
    counters.set(q.topic, n);
    return { ...q, key: `${q.topic}#${n}` };
  });
}
