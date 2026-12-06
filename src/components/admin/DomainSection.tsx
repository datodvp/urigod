"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import {
  refreshDomainAction,
  removeCustomDomainAction,
  setCustomDomainAction,
} from "@/app/admin/actions/domains";
import type { DomainInfo } from "@/lib/admin-contract";
import { useBookingFormat } from "../booking/format";
import { Alert, Field, Section, Spinner, inputClass, smallButton } from "../dashboard/ui";
import { useAction, useErrorText } from "../dashboard/useAction";
import { ConfirmDialog } from "./ConfirmDialog";
import { CopyButton } from "./CopyButton";
import { DomainStatusBadge } from "./badges";

/**
 * Custom domain of one shop. None → form (setCustomDomainAction). Set →
 * status, last check, provider message, the DNS records to add (with copy
 * buttons) and plain-language steps, "Check again" (refreshDomainAction) and
 * "Remove" (confirmed). The latest set/refresh result is preferred over the
 * page data because only it carries ownership TXT records (see
 * storedDomainInfo in src/server/admin/shops.ts).
 */
export function DomainSection({
  shopId,
  domain,
  slugUrl,
}: {
  shopId: string;
  domain: DomainInfo | null;
  slugUrl: string;
}) {
  const t = useTranslations("admin.domain");
  const errorText = useErrorText("admin.errors");
  const f = useBookingFormat();
  const [fresh, setFresh] = useState<DomainInfo | null>(null);
  const info = fresh && (!domain || fresh.domain === domain.domain) ? fresh : domain;

  const save = useAction();
  const [input, setInput] = useState("");
  const [inputMissing, setInputMissing] = useState(false);
  const check = useAction();
  const remove = useAction();
  const [confirmRemove, setConfirmRemove] = useState(false);

  if (!info) {
    return (
      <Section title={t("title")} description={t("intro")}>
        <form
          noValidate
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (!input.trim()) {
              setInputMissing(true);
              return;
            }
            setInputMissing(false);
            save.run(
              () => setCustomDomainAction({ shopId, domain: input.trim() }),
              (r) => {
                setFresh(r.data);
                setInput("");
              },
            );
          }}
        >
          <Field
            label={t("inputLabel")}
            htmlFor="custom-domain"
            hint={t("inputHint")}
            error={
              inputMissing
                ? t("inputMissing")
                : save.error === "invalid_domain" || save.error === "domain_taken"
                  ? errorText(save.error)
                  : null
            }
          >
            <div className="flex flex-col gap-2 sm:flex-row">
              <input
                id="custom-domain"
                inputMode="url"
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                placeholder="madmen.ge"
                value={input}
                onChange={(e) => {
                  setInput(e.target.value);
                  save.reset();
                }}
                className={inputClass}
              />
              <button
                type="submit"
                disabled={save.pending}
                className="flex min-h-12 shrink-0 items-center justify-center gap-2 rounded-xl bg-neutral-900 px-5 font-semibold text-white active:bg-neutral-700 disabled:opacity-60"
              >
                {save.pending && <Spinner />}
                {t("save")}
              </button>
            </div>
          </Field>
          {save.error && save.error !== "invalid_domain" && save.error !== "domain_taken" && (
            <Alert>{errorText(save.error)}</Alert>
          )}
        </form>
      </Section>
    );
  }

  const checkedAt = info.checkedAt
    ? `${f.instantDate(info.checkedAt)}, ${f.instantTime(info.checkedAt)}`
    : null;

  return (
    <Section title={t("title")}>
      <div className="flex flex-col gap-1">
        <p className="flex flex-wrap items-center gap-2">
          <span className="text-lg font-semibold break-all">{info.domain}</span>
          <DomainStatusBadge status={info.status} />
        </p>
        <p className="text-sm text-neutral-700">{t(`explain.${info.status}`)}</p>
        {checkedAt && (
          <p className="text-sm text-neutral-600">{t("checkedAt", { at: checkedAt })}</p>
        )}
        {info.message && (
          <p className="text-sm text-neutral-600">
            {t("providerMessage")}: <span lang="en">{info.message}</span>
          </p>
        )}
      </div>

      {info.records.length > 0 && (
        <div className="flex flex-col gap-3">
          <ol className="flex list-decimal flex-col gap-1 pl-5 text-sm text-neutral-700">
            <li>{t("step1")}</li>
            <li>{t("step2")}</li>
            <li>{t("step3")}</li>
          </ol>
          <ul className="flex flex-col gap-2 md:hidden">
            {info.records.map((r) => (
              <li
                key={`${r.type}-${r.name}-${r.value}`}
                className="flex flex-col gap-2 rounded-xl border border-neutral-200 p-3 text-sm"
              >
                <p>
                  <span className="text-neutral-600">{t("colType")}:</span>{" "}
                  <span className="font-mono font-semibold">{r.type}</span>
                </p>
                <RecordValue label={t("colName")} value={r.name} copyLabel={t("copyName")} />
                <RecordValue label={t("colValue")} value={r.value} copyLabel={t("copyValue")} />
              </li>
            ))}
          </ul>
          <div className="hidden overflow-x-auto rounded-xl border border-neutral-200 md:block">
            <table className="w-full text-left text-sm">
              <thead className="bg-neutral-50 text-xs text-neutral-600 uppercase">
                <tr>
                  <th scope="col" className="px-3 py-2 font-medium">
                    {t("colType")}
                  </th>
                  <th scope="col" className="px-3 py-2 font-medium">
                    {t("colName")}
                  </th>
                  <th scope="col" className="px-3 py-2 font-medium">
                    {t("colValue")}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100">
                {info.records.map((r) => (
                  <tr key={`${r.type}-${r.name}-${r.value}`}>
                    <td className="px-3 py-2 font-mono font-semibold">{r.type}</td>
                    <td className="px-3 py-2">
                      <span className="flex items-center gap-2">
                        <code className="break-all">{r.name}</code>
                        <CopyButton value={r.name} label={t("copyName")} />
                      </span>
                    </td>
                    <td className="px-3 py-2">
                      <span className="flex items-center gap-2">
                        <code className="break-all">{r.value}</code>
                        <CopyButton value={r.value} label={t("copyValue")} />
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-sm text-neutral-600">{t("propagation")}</p>
        </div>
      )}

      {check.error && <Alert>{errorText(check.error)}</Alert>}
      <div className="flex flex-col gap-2 sm:flex-row">
        <button
          type="button"
          disabled={check.pending}
          onClick={() =>
            check.run(
              () => refreshDomainAction({ shopId }),
              (r) => setFresh(r.data),
            )
          }
          className={smallButton}
        >
          {check.pending && <Spinner />}
          {check.pending ? t("checking") : t("checkAgain")}
        </button>
        <button
          type="button"
          onClick={() => {
            remove.reset();
            setConfirmRemove(true);
          }}
          className={`${smallButton} text-red-700`}
        >
          {t("remove")}
        </button>
      </div>
      <p role="status" aria-live="polite" className="text-sm font-medium text-emerald-700">
        {check.success && !check.pending ? t("checked") : ""}
      </p>

      <ConfirmDialog
        open={confirmRemove}
        title={t("removeTitle", { domain: info.domain })}
        confirmLabel={t("removeConfirm")}
        pending={remove.pending}
        error={remove.error ? errorText(remove.error) : null}
        onClose={() => setConfirmRemove(false)}
        onConfirm={() =>
          remove.run(
            () => removeCustomDomainAction({ shopId }),
            () => {
              setConfirmRemove(false);
              setFresh(null);
            },
          )
        }
      >
        <p>{t("removeText", { url: slugUrl.replace(/^https?:\/\//, "") })}</p>
      </ConfirmDialog>
    </Section>
  );
}

function RecordValue({
  label,
  value,
  copyLabel,
}: {
  label: string;
  value: string;
  copyLabel: string;
}) {
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center justify-between gap-2">
        <span className="text-neutral-600">{label}</span>
        <CopyButton value={value} label={copyLabel} />
      </div>
      <code className="rounded-lg bg-neutral-100 px-2 py-1.5 font-semibold break-all">{value}</code>
    </div>
  );
}
