/**
 * Seeds platform defaults (always, idempotent) and — in development only, when ENABLE_DEMO_SEED=true —
 * two fully independent demo libraries with realistic demo data.
 *
 *   npm run db:seed
 */
import { eq } from "drizzle-orm";
import { controlDb, controlPool, c } from "@/server/db/control";
import { hashPassword } from "@/server/auth/password";
import { registerLibrary, setGlobalSetting, DEFAULT_PLATFORM_CONFIG } from "@/server/services/tenants";
import { resolveTenant, type StaffContext } from "@/server/auth/context";
import { t } from "@/server/db/tenant";
import { enrollStudent } from "@/server/services/students";
import { recordPayment } from "@/server/services/fees";
import { addDays, today, localDateTime } from "@/lib/time";
import { ALL_FEATURES } from "@/lib/features";

const PLANS = [
  { code: "starter", name: "Starter", description: "For small reading rooms getting started", prices: { monthly: 499, quarterly: 1399, half_yearly: 2699, yearly: 4999 }, maxStudents: 100, maxStaff: 1, maxBranches: 1, maxMembershipPlans: 10, trialDays: 14, sortOrder: 1,
    features: ["student_portal", "reminders"] },
  { code: "professional", name: "Professional", description: "QR attendance, seats, books, reminders and current affairs", prices: { monthly: 999, quarterly: 2799, half_yearly: 5399, yearly: 9999 }, maxStudents: 400, maxStaff: 5, maxBranches: 1, maxMembershipPlans: 30, trialDays: 14, sortOrder: 2,
    features: ["student_portal", "reminders", "qr_attendance", "gate_qr", "seats", "books", "current_affairs", "custom_branding", "staff_roles", "sms", "whatsapp", "online_payments"] },
  { code: "business", name: "Business", description: "Everything incl. AI, multi-branch and advanced analytics", prices: { monthly: 1999, quarterly: 5599, half_yearly: 10799, yearly: 19999 }, maxStudents: 2000, maxStaff: 25, maxBranches: 10, maxMembershipPlans: 100, trialDays: 14, sortOrder: 3,
    features: ALL_FEATURES as string[] },
];

/** Official, freely syndicated government feeds are enabled; others are added inactive until their terms are reviewed. */
const NEWS_SOURCES = [
  { name: "PIB – Press Information Bureau (English)", url: "https://www.pib.gov.in/RssMain.aspx?ModId=6&Lang=1&Regid=3", category: "government_schemes", language: "en", isActive: true },
  { name: "PIB – पत्र सूचना कार्यालय (हिंदी)", url: "https://www.pib.gov.in/RssMain.aspx?ModId=6&Lang=2&Regid=3", category: "government_schemes", language: "hi", isActive: true },
  { name: "The Hindu – National", url: "https://www.thehindu.com/news/national/feeder/default.rss", category: "national", language: "en", isActive: false },
  { name: "The Hindu – International", url: "https://www.thehindu.com/news/international/feeder/default.rss", category: "international", language: "en", isActive: false },
  { name: "The Hindu – Sci-Tech", url: "https://www.thehindu.com/sci-tech/feeder/default.rss", category: "science_tech", language: "en", isActive: false },
  { name: "The Hindu – Sport", url: "https://www.thehindu.com/sport/feeder/default.rss", category: "sports", language: "en", isActive: false },
  { name: "The Hindu – Business", url: "https://www.thehindu.com/business/Economy/feeder/default.rss", category: "economy", language: "en", isActive: false },
];

async function seedPlatform() {
  const db = controlDb();
  for (const p of PLANS) {
    await db.insert(c.subscriptionPlans).values(p).onConflictDoUpdate({ target: c.subscriptionPlans.code, set: { features: p.features, prices: p.prices } });
  }
  for (const s of NEWS_SOURCES) await db.insert(c.newsSources).values(s).onConflictDoNothing();
  await setGlobalSetting("platform", DEFAULT_PLATFORM_CONFIG).catch(() => {});

  const email = (process.env.SUPERADMIN_EMAIL || "admin@granth.local").toLowerCase();
  const [existing] = await db.select().from(c.platformAdmins).where(eq(c.platformAdmins.email, email));
  if (!existing) {
    const isProd = process.env.NODE_ENV === "production";
    const password = process.env.SUPERADMIN_PASSWORD || (isProd ? null : "Admin@12345");
    if (!password) throw new Error("Set SUPERADMIN_EMAIL and SUPERADMIN_PASSWORD to create the first super admin in production");
    await db.insert(c.platformAdmins).values({ name: "Platform Admin", email, passwordHash: await hashPassword(password), role: "super_admin" });
    console.log(`✓ super admin created: ${email}${isProd ? "" : " / Admin@12345"}`);
  }
  console.log("✓ platform defaults seeded");
}

const FIRST = ["Aarav", "Priya", "Rohit", "Neha", "Vikas", "Anjali", "Sandeep", "Pooja", "Amit", "Kavita", "Rahul", "Shalini", "Deepak", "Ritu", "Manish", "Sneha", "Arjun", "Komal", "Saurabh", "Nidhi", "Harsh", "Sakshi", "Gaurav", "Muskan"];
const LAST = ["Sharma", "Verma", "Yadav", "Gupta", "Singh", "Mishra", "Pandey", "Tiwari", "Maurya", "Srivastava", "Shukla", "Patel"];

async function seedDemoLibrary(spec: { slug: string; name: string; owner: string; mobile: string; email: string; city: string; seats: number; color: string; prefixMobile: string; students: number }) {
  const db = controlDb();
  const [ex] = await db.select().from(c.tenants).where(eq(c.tenants.slug, spec.slug));
  if (ex) { console.log(`• demo library ${spec.slug} exists, skipping`); return; }
  await registerLibrary({
    libraryName: spec.name, ownerName: spec.owner, mobile: spec.mobile, email: spec.email, password: "Owner@12345",
    address: "12, Civil Lines, Near Main Market", city: spec.city, state: "Uttar Pradesh", pinCode: spec.city === "Lucknow" ? "226001" : "211001",
    seatCount: spec.seats, openingTime: "06:00", closingTime: "22:00", workingDays: [0, 1, 2, 3, 4, 5, 6], slug: spec.slug, gstNumber: "",
  }, { forceApprove: true });
  // upgrade demo tenants to Business so every module can be explored
  const [tenant] = await db.select().from(c.tenants).where(eq(c.tenants.slug, spec.slug));
  const [biz] = await db.select().from(c.subscriptionPlans).where(eq(c.subscriptionPlans.code, "business"));
  await db.update(c.subscriptions).set({ planId: biz.id, endsAt: new Date(Date.now() + 30 * 86400e3) }).where(eq(c.subscriptions.tenantId, tenant.id));

  const base = await resolveTenant(spec.slug);
  await base.db.insert(t.settings).values({ key: "branding", value: { primaryColor: spec.color, accentColor: "#f59e0b", tagline: "Focus. Study. Succeed." } })
    .onConflictDoUpdate({ target: t.settings.key, set: { value: { primaryColor: spec.color, accentColor: "#f59e0b", tagline: "Focus. Study. Succeed." } } });
  const [owner] = await base.db.select().from(t.staff).where(eq(t.staff.isOwner, true));
  const [role] = await base.db.select().from(t.roles).where(eq(t.roles.key, "owner"));
  const ctx: StaffContext = { ...base, staff: owner, role, permissions: new Set(role.permissions), supportGrantId: null, ip: "seed" };

  // staff
  const roles = await base.db.select().from(t.roles);
  const rid = (k: string) => roles.find((r) => r.key === k)!.id;
  await base.db.insert(t.staff).values([
    { name: "Ramesh (Reception)", mobile: `${spec.prefixMobile}00001`, email: `reception@${spec.slug}.demo`, passwordHash: await hashPassword("Staff@12345"), roleId: rid("receptionist") },
    { name: "Suresh (Scanner)", mobile: `${spec.prefixMobile}00002`, email: `scanner@${spec.slug}.demo`, passwordHash: await hashPassword("Staff@12345"), roleId: rid("attendance_operator") },
    { name: "Meena (Accounts)", mobile: `${spec.prefixMobile}00003`, email: `accounts@${spec.slug}.demo`, passwordHash: await hashPassword("Staff@12345"), roleId: rid("accountant") },
  ]).onConflictDoNothing();

  const plans = await base.db.select().from(t.membershipPlans);
  const seats = await base.db.select().from(t.seats);
  const plan = (n: string) => plans.find((p) => p.name === n)!;
  const choices = ["Monthly", "Full Day (Monthly)", "Morning Shift", "Evening Shift", "Quarterly", "4 Hours (Monthly)", "8 Hours (Monthly)"];
  let seatIdx = 0;
  const studentIds: string[] = [];
  for (let i = 0; i < spec.students; i++) {
    const name = `${FIRST[(i * 7 + spec.seats) % FIRST.length]} ${LAST[(i * 5 + 3) % LAST.length]}`;
    const p = plan(choices[i % choices.length]);
    const start = addDays(today(), -((i * 3) % 28) - (i % 5 === 0 ? 20 : 0));
    const fixed = p.shift === "full" && i % 2 === 0;
    const r = await enrollStudent(ctx, {
      fullName: name, mobile: `${spec.prefixMobile}${String(10000 + i).slice(-5)}`, whatsapp: null, email: i % 3 === 0 ? `student${i}@${spec.slug}.demo` : null,
      dob: `200${i % 6}-0${(i % 9) + 1}-1${i % 9}`, gender: i % 2 ? "female" : "male", address: "Demo address", city: spec.city,
      guardianName: `Mr. ${LAST[i % LAST.length]}`, guardianMobile: `${spec.prefixMobile}9${String(1000 + i).slice(-4)}`, emergencyContact: null, notes: null,
      enrollmentDate: start, messagingConsent: true,
      membership: { planId: p.id, startDate: start, seatId: fixed && seatIdx < seats.length ? seats[seatIdx++].id : null, discount: i % 6 === 0 ? 100 : 0, chargeAdmission: true, chargeDeposit: true, autoRenew: false },
    });
    studentIds.push(r.student.id);
    if (i === 0) await base.db.update(t.students).set({ passwordHash: await hashPassword("Student@12345") }).where(eq(t.students.id, r.student.id)); // demo student login
    // most students paid fully, some partially, some not at all → realistic dues
    const due = Number(p.fee) - (i % 6 === 0 ? 100 : 0);
    if (i % 4 !== 3) await recordPayment(ctx, { studentId: r.student.id, amount: i % 5 === 1 ? Math.round(due / 2) : due, mode: (["cash", "upi", "upi", "bank_transfer"] as const)[i % 4], reference: i % 4 === 1 ? `UPI${100000 + i}` : null, notes: "demo" });
  }
  // a few days of attendance history
  for (let day = 6; day >= 1; day--) {
    const date = addDays(today(), -day);
    for (let k = 0; k < studentIds.length; k++) {
      if ((k + day) % 3 === 0) continue;
      const entry = localDateTime(date, `${String(7 + (k % 6)).padStart(2, "0")}:${String((k * 7) % 60).padStart(2, "0")}`);
      const minutes = 120 + ((k * 37 + day * 13) % 360);
      await base.db.insert(t.attendanceSessions).values({ studentId: studentIds[k], sessionDate: date, entryAt: entry, exitAt: new Date(entry.getTime() + minutes * 60000), durationMinutes: minutes, status: "closed", exitMethod: "qr", isLate: k % 6 === 0 });
    }
  }
  await base.db.insert(t.books).values([
    { title: "Indian Polity", author: "M. Laxmikanth", publisher: "McGraw Hill", category: "UPSC", quantity: 4, available: 4, rackNumber: "A1" },
    { title: "Lucent's General Knowledge", author: "Lucent", publisher: "Lucent Publications", category: "GK", quantity: 6, available: 6, rackNumber: "A2" },
    { title: "Quantitative Aptitude", author: "R. S. Aggarwal", publisher: "S. Chand", category: "SSC/Banking", quantity: 3, available: 3, rackNumber: "B1" },
    { title: "NCERT History Class 12", author: "NCERT", publisher: "NCERT", category: "NCERT", quantity: 2, available: 2, rackNumber: "C3", isReferenceOnly: true },
  ]);
  await base.db.insert(t.newspapers).values([{ name: "Dainik Jagran", language: "Hindi", copies: 2 }, { name: "The Hindu", language: "English", copies: 1 }, { name: "Amar Ujala", language: "Hindi", copies: 2 }]);
  await base.db.insert(t.magazines).values([{ name: "Pratiyogita Darpan", category: "Competitive", publication: "Upkar", issueDate: today() }]);
  await base.db.insert(t.notices).values([
    { title: "Welcome to the new session!", body: "Please keep your ID card with you. Silence must be maintained in the reading hall.", isPinned: true, category: "announcement" },
    { title: "Water cooler maintenance", body: "The first-floor water cooler will be serviced on Sunday morning.", category: "general" },
  ]);
  await base.db.insert(t.examEvents).values([{ title: "UPSSSC PET", organisation: "UPSSSC", examDate: addDays(today(), 45), applicationDeadline: addDays(today(), 10) }, { title: "SSC CGL Tier I", organisation: "SSC", examDate: addDays(today(), 70) }]);
  await base.db.insert(t.expenses).values([{ category: "electricity", amount: "4200", expenseDate: addDays(today(), -5), note: "Monthly electricity bill" }, { category: "newspaper", amount: "650", expenseDate: addDays(today(), -2) }]);
  console.log(`✓ demo library ${spec.name} → /l/${spec.slug}/login  (owner ${spec.mobile} / Owner@12345; student ${spec.prefixMobile}10000 / Student@12345)`);
}

async function main() {
  await seedPlatform();
  const demo = process.env.ENABLE_DEMO_SEED === "true" && process.env.NODE_ENV !== "production";
  if (demo) {
    await seedDemoLibrary({ slug: "saraswati", name: "Saraswati Reading Library", owner: "Rajesh Kumar", mobile: "9876500001", email: "owner@saraswati.demo", city: "Lucknow", seats: 60, color: "#4f46e5", prefixMobile: "98111", students: 24 });
    await seedDemoLibrary({ slug: "gyandeep", name: "Gyan Deep Study Point", owner: "Sunita Devi", mobile: "9876500002", email: "owner@gyandeep.demo", city: "Prayagraj", seats: 40, color: "#0f766e", prefixMobile: "98222", students: 14 });
  }
  await controlPool().end();
  process.exit(0);
}
main().catch((e) => { console.error(e); process.exit(1); });
