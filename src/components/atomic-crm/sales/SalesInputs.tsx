import { required, useRecordContext } from "ra-core";
import { BooleanInput } from "@/components/admin/boolean-input";
import { TextInput } from "@/components/admin/text-input";

import type { Sale } from "../types";

export function SalesInputs() {
  const record = useRecordContext<Sale>();
  return (
    <div className="space-y-4 w-full">
      <TextInput source="first_name" validate={required()} helperText={false} />
      <TextInput source="last_name" validate={required()} helperText={false} />
      <TextInput source="email" readOnly helperText={false} />
      {record?.administrator ? (
        <BooleanInput source="administrator" readOnly helperText={false} />
      ) : (
        <BooleanInput source="read_only" helperText={false} />
      )}
    </div>
  );
}
