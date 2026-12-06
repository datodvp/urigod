"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { addTimeOffAction, deleteTimeOffAction } from "@/app/dashboard/actions/staff";
import { addDays, localDateOf, localMinutesOf } from "@/core/availability/time";
import type { TimeOffItem } from "@/lib/dashboard-contract";
import { TimeSelect } from "../TimeSelect";
import { SHOP_TIME_ZONE, useDashboardFormat } from "../format";
import { EmptyState, Field, FormFooter, Spinner, Switch, inputClass, smallButton } from "../ui";
import { useAction, useErrorText } from "../useAction";

const MAX_SPAN_DAYS = 366;

/** Upcoming time off (list + delete) and the add form ("whole days" shortcut). */
export function TimeOffSection({
  staffId,
  items,
  today,
}: {
  staffId: string;
  items: TimeOffItem[];
  today: string;
}) {
  const t = useTranslations("dashboard.timeOff");
  return (
    <div className="flex flex-col gap-4">
      {items.length === 0 ? (
        <EmptyState>{t("empty")}</EmptyState>
      ) : (
        <ul className="flex flex-col gap-2">
          {items.map((item) => (
            <TimeOffRow key={item.id} item={item} />
          ))}
        </ul>
      )}
      <AddTimeOff staffId={staffId} today={today} />
    </div>
  );
}

function TimeOffRow({ item }: { item: TimeOffItem }) {
  const t = useTranslations("dashboard.timeOff");
  const f = useDashboardFormat();
  const errorText = useErrorText();
  const { run, pending, error } = useAction();
  const [confirm, setConfirm] = useState(false);

  const start = new Date(item.startAt);
  const end = new Date(item.endAt);
  const wholeDays =
    localMinutesOf(start, SHOP_TIME_ZONE) === 0 && localMinutesOf(end, SHOP_TIME_ZONE) === 0;
  let label: string;
  if (wholeDays) {
    const first = localDateOf(start, SHOP_TIME_ZONE);
    const last = addDays(localDateOf(end, SHOP_TIME_ZONE), -1);
    label =
      first === last
        ? t("wholeDay", { date: f.localDate(first) })
        : t("wholeDays", { from: f.localDate(first), to: f.localDate(last) });
  } else {
    label = `${f.instantDate(item.startAt)} ${f.instantTime(item.startAt)} → ${f.instantDate(item.endAt)} ${f.instantTime(item.endAt)}`;
  }

  return (
    <li className="flex flex-col gap-2 rounded-xl border border-neutral-200 p-3">
      <div className="flex items-center gap-2">
        <div className="min-w-0 flex-1">
          <p className="font-medium break-words">{label}</p>
          {item.reason && <p className="text-sm break-words text-neutral-600">{item.reason}</p>}
        </div>
        {!confirm && (
          <button type="button" className={smallButton} onClick={() => setConfirm(true)}>
            {t("delete")}
          </button>
        )}
      </div>
      {confirm && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm">{t("deleteQuestion")}</span>
          <button
            type="button"
            disabled={pending}
            onClick={() => run(() => deleteTimeOffAction({ id: item.id }))}
            className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-red-700 px-3 text-sm font-semibold text-white active:bg-red-800 disabled:opacity-60"
          >
            {pending && <Spinner />}
            {t("deleteYes")}
          </button>
          <button
            type="button"
            disabled={pending}
            className={smallButton}
            onClick={() => setConfirm(false)}
          >
            {t("deleteNo")}
          </button>
        </div>
      )}
      {error && (
        <p role="alert" className="text-sm text-red-700">
          {errorText(error)}
        </p>
      )}
    </li>
  );
}

function AddTimeOff({ staffId, today }: { staffId: string; today: string }) {
  const t = useTranslations("dashboard.timeOff");
  const { run, pending, error, success, reset } = useAction();
  const [wholeDays, setWholeDays] = useState(true);
  const [startDate, setStartDate] = useState(today);
  const [startTime, setStartTime] = useState("10:00");
  const [endDate, setEndDate] = useState(today);
  const [endTime, setEndTime] = useState("14:00");
  const [reason, setReason] = useState("");
  const [problem, setProblem] = useState<string | null>(null);

  return (
    <form
      noValidate
      className="flex flex-col gap-4 rounded-xl bg-neutral-50 p-3"
      onSubmit={(e) => {
        e.preventDefault();
        // Whole days: from 00:00 of the first day to 00:00 after the last day.
        const input = wholeDays
          ? {
              startDate,
              startTime: "00:00",
              endDate: endDate ? addDays(endDate, 1) : "",
              endTime: "00:00",
            }
          : { startDate, startTime, endDate, endTime };
        if (!input.startDate || !input.endDate) {
          setProblem(t("missingDates"));
          return;
        }
        if (`${input.endDate}T${input.endTime}` <= `${input.startDate}T${input.startTime}`) {
          setProblem(t("orderError"));
          return;
        }
        if (input.endDate > addDays(input.startDate, MAX_SPAN_DAYS)) {
          setProblem(t("tooLong"));
          return;
        }
        setProblem(null);
        run(
          () => addTimeOffAction({ staffId, ...input, reason: reason.trim() || undefined }),
          () => setReason(""),
        );
      }}
    >
      <h3 className="font-medium">{t("addTitle")}</h3>
      <Switch
        id="to-whole"
        checked={wholeDays}
        onChange={(v) => {
          reset();
          setWholeDays(v);
        }}
        label={t("wholeDaysToggle")}
      />
      <div className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2">
        <Field label={wholeDays ? t("firstDay") : t("startDate")} htmlFor="to-start-date">
          <input
            id="to-start-date"
            type="date"
            value={startDate}
            onChange={(e) => {
              setStartDate(e.target.value);
              if (e.target.value && endDate < e.target.value) setEndDate(e.target.value);
            }}
            className={inputClass}
          />
        </Field>
        {!wholeDays && (
          <Field label={t("startTime")} htmlFor="to-start-time">
            <TimeSelect id="to-start-time" value={startTime} onChange={setStartTime} />
          </Field>
        )}
        <Field label={wholeDays ? t("lastDay") : t("endDate")} htmlFor="to-end-date">
          <input
            id="to-end-date"
            type="date"
            value={endDate}
            min={startDate}
            onChange={(e) => setEndDate(e.target.value)}
            className={inputClass}
          />
        </Field>
        {!wholeDays && (
          <Field label={t("endTime")} htmlFor="to-end-time">
            <TimeSelect id="to-end-time" value={endTime} onChange={setEndTime} />
          </Field>
        )}
      </div>
      <Field label={t("reason")} htmlFor="to-reason" hint={t("reasonHint")}>
        <input
          id="to-reason"
          maxLength={200}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          className={inputClass}
        />
      </Field>
      {problem && (
        <p role="alert" className="text-sm text-red-700">
          {problem}
        </p>
      )}
      <FormFooter
        pending={pending}
        error={error}
        success={success}
        label={t("add")}
        successText={t("added")}
      />
    </form>
  );
}
