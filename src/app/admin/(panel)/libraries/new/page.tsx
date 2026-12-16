import { adminPage } from "@/server/auth/context";
import { Card, Field, Input, PageHeader } from "@/components/ui";
import { ApiForm, UploadField } from "@/components/ui/client";

export default async function NewLibrary() {
  await adminPage(["super_admin"]);
  return (
    <>
      <PageHeader back="/admin/libraries" title="Create library" description="Creates the tenant, provisions its private database, runs migrations and creates the owner account." />
      <Card className="p-6">
        <ApiForm action="/api/admin/tenants" submitLabel="Create & provision" successMessage="Library created" redirectTo="/admin/libraries/:id">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Library name" required><Input name="libraryName" required /></Field>
            <Field label="URL slug (optional)"><Input name="slug" pattern="[a-z0-9][a-z0-9-]{2,38}" /></Field>
            <Field label="Address" required className="sm:col-span-2"><Input name="address" required /></Field>
            <Field label="City" required><Input name="city" required /></Field>
            <Field label="State" required><Input name="state" required defaultValue="Uttar Pradesh" /></Field>
            <Field label="PIN code" required><Input name="pinCode" required pattern="\d{6}" /></Field>
            <Field label="Seats" required><Input name="seatCount" type="number" data-type="number" defaultValue={50} min={1} required /></Field>
            <Field label="Opening" required><Input name="openingTime" type="time" defaultValue="06:00" required /></Field>
            <Field label="Closing" required><Input name="closingTime" type="time" defaultValue="22:00" required /></Field>
            <Field label="GSTIN"><Input name="gstNumber" /></Field>
            <Field label="Logo"><UploadField endpoint="/api/register/upload?kind=logo" name="logoUrl" /></Field>
            <Field label="Owner name" required><Input name="ownerName" required /></Field>
            <Field label="Owner mobile" required><Input name="mobile" required pattern="[6-9]\d{9}" /></Field>
            <Field label="Owner email" required><Input name="email" type="email" required /></Field>
            <Field label="Initial owner password" required hint="Share securely; owner should change it."><Input name="password" type="password" required minLength={8} /></Field>
          </div>
          {[0, 1, 2, 3, 4, 5, 6].map((d) => <input key={d} type="hidden" name="workingDays[]" value={d} data-type="number" />)}
        </ApiForm>
      </Card>
    </>
  );
}
