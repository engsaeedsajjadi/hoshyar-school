import { z } from "zod";
import { api } from "@/server/http";
import { learner } from "@/server/learner";
import { startAssessment } from "@/server/services/assessments";

const body = z.object({ subject: z.string().max(40).optional(), kind: z.enum(["placement", "practice", "session_quiz", "chapter", "weekly", "monthly", "school_mock", "comprehensive"]).default("practice"), topicId: z.uuid().optional(), chapterId: z.uuid().optional(), assignmentId: z.uuid().optional(), count: z.number().int().min(1).max(30).optional() });
export const POST = api({ permission: "learn", body, limit: { name: "assess-start", max: 30, windowSec: 60 } }, async ({ user, body: { subject, ...b } }) => startAssessment(learner(user), { ...b, subjectCode: subject }));
