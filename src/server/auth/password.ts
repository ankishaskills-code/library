import "server-only";
import bcrypt from "bcryptjs";
import { z } from "zod";

export const hashPassword = (p: string) => bcrypt.hash(p, 12);
export const verifyPassword = (p: string, h: string) => bcrypt.compare(p, h);
export const passwordSchema = z.string().min(8, "Password must be at least 8 characters").max(128)
  .regex(/[A-Za-z]/, "Password must contain a letter").regex(/[0-9]/, "Password must contain a number");
// constant-time-ish dummy compare to avoid user enumeration via timing
const DUMMY = "$2a$12$CwTycUXWue0Thq9StjUM0uJ8.hKDuQ4R6wXoN2oQd5pLL3.vC1hHe";
export const dummyVerify = (p: string) => bcrypt.compare(p, DUMMY).then(() => false);
