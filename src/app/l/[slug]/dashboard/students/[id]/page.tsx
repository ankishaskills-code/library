import Link from "next/link";
import { notFound } from "next/navigation";
import { CalendarClock, IdCard, Pencil, Receipt, FileText, Armchair, BookOpen, Clock } from "lucide-react";
import { staffPage, hasFeature } from "@/server/auth/context";
import { studentProfile } from "@/server/services/students";
import { listPlans } from "@/server/services/plans";
import { privUrl } from "@/server/storage";
import { Card, CardHeader, CardBody, PageHeader, Table, THead, Th, Tr, Td, StatusBadge, Badge, EmptyState, LinkButton, Avatar, Tabs, Stat } from "@/components/ui";
import { ActionButton, ModalButton } from "@/components/ui/client";
import { fmtDate, fmtDateTime, fmtDuration, fmtTime, inr, titleCase } from "@/lib/format";
import { today } from "@/lib/time";
import { PaymentForm, ChargeForm, RefundForm, RenewForm, CorrectionForm, DocumentForm, NotifyForm, PortalPasswordForm } from "../../forms";

export const dynamic = "force-dynamic";

export default async function StudentProfile({ params, searchParams }: { params: Promise<{ slug: string; id: string }>; searchParams: Promise<{ tab?: string }> }) {
  const { slug, id } = await params;
  const { tab = "overview" } = await searchParams;
  const s = await staffPage(slug, "students.view");
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const p = await studentProfile(s.db, id);
  if (!p) notFound();
  const st = p.student;
  const b = `/l/${slug}/dashboard`;
  const api = `/api/t/${slug}`;
  const d = today();
  const can = (x: string) => s.permissions.has(x as never);
  const current = p.memberships.find((m) => m.status === "active" && m.startDate <= d && m.endDate >= d) ?? p.memberships.find((m) => m.status === "upcoming");
  const last = p.memberships.find((m) => m.status !== "cancelled");
  const openCharges = p.charges.filter((c) => c.status === "unpaid" || c.status === "partial").map((c) => ({ id: c.id, description: c.description, outstanding: Number(c.amount) - Number(c.discount) - Number(c.paidAmount), dueDate: c.dueDate }));
  const plans = can("memberships.manage") ? await listPlans(s) : [];
  const seatsOn = hasFeature(s, "seats");
  const daysLeft = current ? Math.round((Date.parse(current.endDate) - Date.parse(d)) / 864e5) : null;
  const tabs = [
    { key: "overview", label: "Overview", href: `?tab=overview` },
    { key: "fees", label: `Fees${p.balance.due > 0 ? ` · ${inr(p.balance.due)}` : ""}`, href: `?tab=fees` },
    { key: "attendance", label: "Attendance", href: `?tab=attendance` },
    { key: "memberships", label: "Memberships", href: `?tab=memberships` },
    { key: "documents", label: "Documents", href: `?tab=documents` },
    ...(hasFeature(s, "books") ? [{ key: "books", label: "Books", href: `?tab=books` }] : []),
  ];

  return (
    <>
      <PageHeader back={`${b}/students`} title={
        <span className="flex items-center gap-3"><Avatar src={privUrl(slug, st.photoUrl)} name={st.fullName} size={48} /><span>{st.fullName}<span className="block text-sm font-normal text-muted">{st.studentCode} · {st.mobile}</span></span></span>
      } actions={<>
        <LinkButton variant="outline" href={`${b}/students/${id}/id-card`}><IdCard className="h-4 w-4" />ID card</LinkButton>
        {can("students.manage") && <LinkButton variant="outline" href={`${b}/students/${id}/edit`}><Pencil className="h-4 w-4" />Edit</LinkButton>}
        {can("fees.collect") && <ModalButton label="Collect fee" title={`Collect payment · ${st.fullName}`} icon={<Receipt className="h-4 w-4" />}><PaymentForm slug={slug} studentId={id} charges={openCharges} suggested={p.balance.due} /></ModalButton>}
        {can("memberships.manage") && <ModalButton variant={current ? "outline" : "primary"} label={last ? "Renew" : "Assign plan"} title={last ? "Renew membership" : "Assign membership"} icon={<CalendarClock className="h-4 w-4" />} wide><RenewForm slug={slug} studentId={id} plans={plans} defaultPlanId={last?.planId ?? undefined} seatsEnabled={seatsOn} today={d} hasSeat={Boolean(p.seat)} /></ModalButton>}
      </>} />

      {st.status === "pending" && (
        <Card className="mb-4 flex flex-wrap items-center justify-between gap-3 border-amber-300 bg-amber-50 p-4 dark:bg-amber-950/40">
          <p className="text-sm">This student registered online and is waiting for approval. Assign a plan to activate, or reject.</p>
          {can("students.manage") && <ActionButton url={`${api}/students/${id}`} method="PATCH" body={{ status: "inactive" }} confirm="Reject this registration?">Reject</ActionButton>}
        </Card>
      )}

      <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Membership" value={current ? current.planName : "None"} sub={current ? `${fmtDate(current.startDate)} → ${fmtDate(current.endDate)}${daysLeft !== null ? ` · ${daysLeft}d left` : ""}` : last ? `Expired ${fmtDate(last.endDate)}` : "No plan assigned"} icon={CalendarClock} tone={current ? (daysLeft! <= 3 ? "amber" : "green") : "red"} />
        <Stat label="Balance due" value={inr(p.balance.due)} sub={p.balance.overdue > 0 ? `${inr(p.balance.overdue)} overdue` : p.balance.credit > 0 ? `${inr(p.balance.credit)} advance credit` : "No overdue"} icon={Receipt} tone={p.balance.overdue > 0 ? "red" : "gray"} />
        <Stat label="This month" value={fmtDuration(p.stats.monthMinutes)} sub={`${p.stats.monthDays} days present`} icon={Clock} tone="blue" />
        {seatsOn && <Stat label="Seat" value={p.seat ? p.seat.seat.code : "—"} sub={p.seat ? `${p.seat.floor.name} · ${titleCase(p.seat.allocation.shift)} till ${fmtDate(p.seat.allocation.endDate)}` : "Not allocated"} icon={Armchair} tone="violet" />}
      </div>

      <Tabs tabs={tabs} active={tab} />

      {tab === "overview" && (
        <div className="grid gap-6 lg:grid-cols-3">
          <Card className="lg:col-span-2">
            <CardHeader title="Details" action={<StatusBadge status={st.status} />} />
            <CardBody>
              <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
                {([["WhatsApp", st.whatsapp], ["Email", st.email], ["Date of birth", fmtDate(st.dob)], ["Gender", st.gender && titleCase(st.gender)], ["Address", [st.address, st.city].filter(Boolean).join(", ")], ["Guardian", [st.guardianName, st.guardianMobile].filter(Boolean).join(" · ")], ["Emergency contact", st.emergencyContact], ["Enrolled", fmtDate(st.enrollmentDate)], ["Source", titleCase(st.source)], ["Messaging consent", st.messagingConsentAt ? `Yes, since ${fmtDate(st.messagingConsentAt)}` : "Not given"], ["ID verified", st.idVerified ? "Yes" : "No"], ["Total study time", fmtDuration(p.stats.totalMinutes)]] as const).map(([k, v]) => (
                  <div key={k}><dt className="text-muted">{k}</dt><dd className="font-medium">{v || "—"}</dd></div>
                ))}
              </dl>
              {st.notes && <p className="mt-4 rounded-lg bg-surface-2 p-3 text-sm">{st.notes}</p>}
            </CardBody>
          </Card>
          <Card>
            <CardHeader title="Actions" />
            <CardBody className="flex flex-col items-start gap-2">
              {can("attendance.scan") && <ActionButton url={`${api}/attendance/manual`} body={{ studentId: id }} successMessage="Attendance updated">Manual check-in / check-out</ActionButton>}
              {can("notifications.manage") && <ModalButton variant="outline" size="sm" label="Send message" title={`Message ${st.fullName}`}><NotifyForm slug={slug} studentIds={[id]} /></ModalButton>}
              {can("students.manage") && !st.idVerified && <ActionButton url={`${api}/students/${id}`} method="PATCH" body={{ idVerified: true }}>Mark ID verified</ActionButton>}
              {can("students.manage") && <ModalButton variant="outline" size="sm" label="Set portal password" title={`Portal password · ${st.fullName}`}><PortalPasswordForm slug={slug} studentId={id} /></ModalButton>}
              {can("students.manage") && <ActionButton url={`${api}/students/${id}/rotate-qr`} confirm="Re-issue QR? The old ID card will stop working (use for lost cards).">Re-issue QR code</ActionButton>}
              {can("students.manage") && st.status === "active" && <ActionButton url={`${api}/students/${id}`} method="PATCH" body={{ status: "inactive" }} confirm="Mark student inactive?">Mark inactive</ActionButton>}
              {can("students.manage") && st.status !== "left" && <ActionButton url={`${api}/students/${id}`} method="PATCH" body={{ status: "left" }} confirm="Mark as left? Their seat will be released.">Mark as left</ActionButton>}
              {can("students.manage") && (st.status === "inactive" || st.status === "left") && <ActionButton url={`${api}/students/${id}`} method="PATCH" body={{ status: "active" }}>Re-activate</ActionButton>}
            </CardBody>
          </Card>
        </div>
      )}

      {tab === "fees" && (
        <div className="space-y-6">
          <Card>
            <CardHeader title="Charges" action={can("fees.manage") && <ModalButton size="sm" variant="outline" label="Add charge" title="Add charge"><ChargeForm slug={slug} studentId={id} /></ModalButton>} />
            {p.charges.length === 0 ? <EmptyState title="No charges" /> : (
              <Table><THead><tr><Th>Description</Th><Th>Due</Th><Th>Amount</Th><Th>Discount</Th><Th>Paid</Th><Th>Status</Th><Th /></tr></THead><tbody>
                {p.charges.map((c) => (
                  <Tr key={c.id}>
                    <Td>{c.description}<p className="text-xs text-muted">{titleCase(c.type)}</p></Td>
                    <Td className={c.dueDate < d && (c.status === "unpaid" || c.status === "partial") ? "text-red-600" : ""}>{fmtDate(c.dueDate)}</Td>
                    <Td>{inr(c.amount)}</Td><Td>{Number(c.discount) ? inr(c.discount) : "—"}</Td><Td>{inr(c.paidAmount)}</Td>
                    <Td><StatusBadge status={c.status === "unpaid" && c.dueDate < d ? "overdue" : c.status} /></Td>
                    <Td>{can("fees.manage") && (c.status === "unpaid" || c.status === "partial") && (
                      <div className="flex gap-1">
                        <ActionButton url={`${api}/charges/${c.id}`} method="PATCH" prompt="Discount amount (₹)" promptKey="discount" successMessage="Discount applied">Discount</ActionButton>
                        {Number(c.paidAmount) === 0 && <ActionButton url={`${api}/charges/${c.id}`} method="PATCH" body={{ status: "waived" }} confirm="Waive this charge?">Waive</ActionButton>}
                      </div>)}</Td>
                  </Tr>
                ))}
              </tbody></Table>)}
          </Card>
          <Card>
            <CardHeader title="Payments" description={p.balance.credit > 0 ? `Advance credit available: ${inr(p.balance.credit)}` : undefined} />
            {p.payments.length === 0 ? <EmptyState title="No payments yet" /> : (
              <Table><THead><tr><Th>Receipt</Th><Th>Date</Th><Th>Amount</Th><Th>Mode</Th><Th>Status</Th><Th /></tr></THead><tbody>
                {p.payments.map((x) => (
                  <Tr key={x.id}>
                    <Td><span className="font-medium">{x.receiptNo ? `#${x.receiptNo}` : "—"}</span><p className="font-mono text-xs text-muted">{x.txnId}</p></Td>
                    <Td>{fmtDateTime(x.paidAt ?? x.createdAt)}</Td>
                    <Td>{inr(x.amount)}{Number(x.refundedAmount) > 0 && <p className="text-xs text-red-600">−{inr(x.refundedAmount)} refunded</p>}</Td>
                    <Td>{titleCase(x.mode)}{x.reference && <p className="text-xs text-muted">{x.reference}</p>}</Td>
                    <Td><StatusBadge status={x.status} /></Td>
                    <Td><div className="flex gap-1">
                      {x.receiptNo && <LinkButton size="sm" variant="ghost" href={`${api}/payments/${x.id}/receipt`} target="_blank" prefetch={false}><FileText className="h-4 w-4" />PDF</LinkButton>}
                      {can("fees.refund") && (x.status === "success" || x.status === "partially_refunded") && Number(x.amount) - Number(x.refundedAmount) > 0 && (
                        <ModalButton size="sm" variant="ghost" label="Refund" title={`Refund · ${x.txnId}`}><RefundForm slug={slug} paymentId={x.id} max={Number(x.amount) - Number(x.refundedAmount)} /></ModalButton>)}
                    </div></Td>
                  </Tr>
                ))}
              </tbody></Table>)}
          </Card>
        </div>
      )}

      {tab === "attendance" && (
        <Card>
          <CardHeader title="Recent sessions" description="Last 60 visits. Corrections are audit-logged." />
          {p.attendance.length === 0 ? <EmptyState icon={Clock} title="No attendance yet" /> : (
            <Table><THead><tr><Th>Date</Th><Th>Entry</Th><Th>Exit</Th><Th>Duration</Th><Th>Flags</Th><Th /></tr></THead><tbody>
              {p.attendance.map((a) => (
                <Tr key={a.id}>
                  <Td>{fmtDate(a.sessionDate)}</Td><Td>{fmtTime(a.entryAt)} <span className="text-xs text-muted">{a.entryMethod}</span></Td>
                  <Td>{a.exitAt ? fmtTime(a.exitAt) : <Badge tone="green">Inside</Badge>}</Td><Td>{fmtDuration(a.durationMinutes)}</Td>
                  <Td className="space-x-1">{a.isLate && <Badge tone="amber">Late</Badge>}{a.isEarlyExit && <Badge tone="amber">Early exit</Badge>}{a.status === "auto_closed" && <Badge>Auto-closed</Badge>}{a.status === "corrected" && <Badge tone="blue" >Corrected</Badge>}</Td>
                  <Td>{can("attendance.correct") && <ModalButton size="sm" variant="ghost" label="Correct" title="Correct attendance"><CorrectionForm slug={slug} session={a} /></ModalButton>}</Td>
                </Tr>
              ))}
            </tbody></Table>)}
        </Card>
      )}

      {tab === "memberships" && (
        <Card>
          <CardHeader title="Membership history" />
          {p.memberships.length === 0 ? <EmptyState icon={CalendarClock} title="No memberships" /> : (
            <Table><THead><tr><Th>Plan</Th><Th>Period</Th><Th>Fee</Th><Th>Auto-renew</Th><Th>Status</Th><Th /></tr></THead><tbody>
              {p.memberships.map((m) => (
                <Tr key={m.id}>
                  <Td className="font-medium">{m.planName}<p className="text-xs font-normal text-muted">{titleCase(m.shift)}{m.dailyHours ? ` · ${m.dailyHours} h/day` : ""}</p></Td>
                  <Td>{fmtDate(m.startDate)} → {fmtDate(m.endDate)}</Td><Td>{inr(m.fee)}</Td>
                  <Td>{can("memberships.manage") && (m.status === "active" || m.status === "upcoming") ? <ActionButton url={`${api}/memberships/${m.id}`} method="PATCH" body={{ autoRenew: !m.autoRenew }}>{m.autoRenew ? "On · turn off" : "Off · turn on"}</ActionButton> : m.autoRenew ? "On" : "Off"}</Td>
                  <Td><StatusBadge status={m.status} /></Td>
                  <Td>{can("memberships.manage") && (m.status === "active" || m.status === "upcoming") && <ActionButton url={`${api}/memberships/${m.id}/cancel`} prompt="Reason for cancelling this membership?" confirm="Cancel membership? Unpaid charges will be cancelled and the seat released.">Cancel</ActionButton>}</Td>
                </Tr>
              ))}
            </tbody></Table>)}
        </Card>
      )}

      {tab === "documents" && (
        <Card>
          <CardHeader title="Documents" description="Private files — visible only to staff of this library and the student." action={can("students.manage") && <ModalButton size="sm" label="Upload" title="Upload document"><DocumentForm slug={slug} studentId={id} /></ModalButton>} />
          {p.documents.length === 0 ? <EmptyState icon={FileText} title="No documents uploaded" /> : (
            <Table><THead><tr><Th>Type</Th><Th>File</Th><Th>Uploaded</Th><Th /></tr></THead><tbody>
              {p.documents.map((x) => (
                <Tr key={x.id}><Td>{titleCase(x.kind)}</Td><Td><a href={privUrl(slug, x.fileUrl) ?? "#"} target="_blank" className="text-brand hover:underline">{x.fileName}</a></Td><Td>{fmtDateTime(x.createdAt)}</Td>
                  <Td>{can("students.manage") && <ActionButton url={`${api}/students/${id}/documents/${x.id}`} method="DELETE" confirm="Delete this document?">Delete</ActionButton>}</Td></Tr>
              ))}
            </tbody></Table>)}
        </Card>
      )}

      {tab === "books" && (
        <Card>
          <CardHeader title="Book issues" />
          {p.issues.length === 0 ? <EmptyState icon={BookOpen} title="No books issued" /> : (
            <Table><THead><tr><Th>Book</Th><Th>Issued</Th><Th>Due</Th><Th>Returned</Th></tr></THead><tbody>
              {p.issues.map((x) => <Tr key={x.issue.id}><Td>{x.book.title}</Td><Td>{fmtDate(x.issue.issuedAt)}</Td><Td>{fmtDate(x.issue.dueDate)}</Td><Td>{x.issue.returnedAt ? fmtDate(x.issue.returnedAt) : <StatusBadge status={x.issue.dueDate < d ? "overdue" : "open"} />}</Td></Tr>)}
            </tbody></Table>)}
        </Card>
      )}
      <p className="mt-6 text-xs text-muted"><Link href={`${b}/audit?entity=${id}`} className="hover:text-brand">View activity log for this student →</Link></p>
    </>
  );
}
