import { useMutation } from "@tanstack/react-query";
import { useTranslate } from "ra-core";
import { useFormContext, useWatch } from "react-hook-form";
import { Button } from "@/components/ui/button";

import { api } from "../providers/holedo/api";

type HoledoCompany = {
  id: number;
  name: string;
  city: string | null;
  country: string | null;
};

/** Links a CRM company to the public Holedo company profile it is about. */
export const HoledoCompanyInput = () => {
  const translate = useTranslate();
  const { getValues, setValue } = useFormContext();
  const linkedId = useWatch({ name: "holedo_company_id" });
  const linkedName = useWatch({ name: "holedo_company_name" });
  const search = useMutation({
    mutationFn: (name: string) =>
      api<{ data: HoledoCompany[] }>(
        `/api/holedo-companies?${new URLSearchParams({ name })}`,
      ),
  });

  const link = (company: HoledoCompany | null) => {
    const options = { shouldDirty: true };
    setValue("holedo_company_id", company?.id ?? null, options);
    setValue("holedo_company_name", company?.name ?? null, options);
    search.reset();
  };

  return (
    <div className="flex flex-col gap-2 text-sm">
      <span className="font-medium">
        {translate("resources.companies.holedo.title", {
          _: "Holedo company profile",
        })}
      </span>
      {linkedId ? (
        <div className="flex items-center justify-between gap-2">
          <span>{linkedName}</span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => link(null)}
          >
            {translate("resources.companies.holedo.unlink", { _: "Unlink" })}
          </Button>
        </div>
      ) : (
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="self-start"
          disabled={search.isPending}
          onClick={() => {
            const name = String(getValues("name") ?? "").trim();
            if (name) search.mutate(name);
          }}
        >
          {translate("resources.companies.holedo.find", {
            _: "Find by company name",
          })}
        </Button>
      )}
      {search.data?.data.map((company) => (
        <Button
          key={company.id}
          type="button"
          variant="ghost"
          className="justify-start h-auto whitespace-normal text-left"
          onClick={() => link(company)}
        >
          {[company.name, company.city, company.country]
            .filter(Boolean)
            .join(", ")}
        </Button>
      ))}
      {(search.data?.data.length === 0 || search.isError) && (
        <span className="text-muted-foreground" role="status">
          {search.isError
            ? translate("resources.companies.holedo.error", {
                _: "Holedo could not be reached. Try again later.",
              })
            : translate("resources.companies.holedo.none", {
                _: "No matching company profile on Holedo.",
              })}
        </span>
      )}
    </div>
  );
};
