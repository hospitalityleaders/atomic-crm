import { useQuery } from "@tanstack/react-query";
import { useRecordContext, useTranslate } from "ra-core";
import { DataTable } from "@/components/admin/data-table";
import { ExportButton } from "@/components/admin/export-button";
import { List } from "@/components/admin/list";
import { SearchInput } from "@/components/admin/search-input";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

import { TopToolbar } from "../layout/TopToolbar";
import { api } from "../providers/holedo/api";

const SalesListActions = () => (
  <TopToolbar>
    <ExportButton />
    <ManagePeopleButton />
  </TopToolbar>
);

/** People join and leave a company in Holedo; its administrators get the way there. */
const ManagePeopleButton = () => {
  const translate = useTranslate();
  const { data } = useQuery({
    queryKey: ["workspaces"],
    queryFn: () =>
      api<{
        data: { active: boolean; workspace_type: string; role: string }[];
        membersUrl: string;
      }>("/api/workspaces"),
  });
  const active = data?.data.find((workspace) => workspace.active);
  if (active?.workspace_type !== "company" || active.role !== "administrator")
    return null;
  return (
    <Button variant="outline" asChild>
      <a href={data?.membersUrl}>
        {translate("resources.sales.action.manage", {
          _: "Manage people in Holedo",
        })}
      </a>
    </Button>
  );
};

const filters = [<SearchInput source="q" alwaysOn />];

const OptionsField = (_props: { label?: string | boolean }) => {
  const record = useRecordContext();
  const translate = useTranslate();
  if (!record) return null;
  return (
    <div className="flex flex-row gap-1">
      {record.administrator && (
        <Badge
          variant="outline"
          className="border-blue-300 dark:border-blue-700"
        >
          {translate("resources.sales.fields.administrator")}
        </Badge>
      )}
      {record.read_only && (
        <Badge variant="outline">
          {translate("resources.sales.fields.read_only", {
            _: "Can only read",
          })}
        </Badge>
      )}
      {record.disabled && (
        <Badge
          variant="outline"
          className="border-orange-300 dark:border-orange-700"
        >
          {translate("resources.sales.fields.disabled")}
        </Badge>
      )}
    </div>
  );
};

export function SalesList() {
  return (
    <List
      filters={filters}
      actions={<SalesListActions />}
      sort={{ field: "first_name", order: "ASC" }}
    >
      <DataTable>
        <DataTable.Col source="first_name" />
        <DataTable.Col source="last_name" />
        <DataTable.Col source="email" />
        <DataTable.Col label={false}>
          <OptionsField />
        </DataTable.Col>
      </DataTable>
    </List>
  );
}
