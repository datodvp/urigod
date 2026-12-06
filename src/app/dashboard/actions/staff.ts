"use server";

import type {
  ActionResult,
  AddTimeOffInput,
  SaveStaffInput,
  SetStaffServicesInput,
  SetWorkingHoursInput,
  UploadError,
} from "@/lib/dashboard-contract";
import {
  addTimeOff,
  deleteTimeOff,
  saveStaff,
  setStaffServices,
  setWorkingHours,
} from "@/server/dashboard/catalog-mutations";
import { removeStaffPhoto, uploadStaffPhoto } from "@/server/dashboard/uploads";

/*
 * Staff Server Actions. Contract: src/lib/dashboard-contract.ts.
 * Logic: src/server/dashboard/catalog-mutations.ts and uploads.ts.
 * No delete for staff: deactivate.
 */

/** Creates the staff member when `id` is omitted, else updates it. */
export async function saveStaffAction(
  input: SaveStaffInput,
): Promise<ActionResult<{ id: string }>> {
  return saveStaff(input);
}

/** Replaces the staff member's service set in one transaction. */
export async function setStaffServicesAction(input: SetStaffServicesInput): Promise<ActionResult> {
  return setStaffServices(input);
}

/** Replaces all working-hour ranges of the staff member in one transaction. */
export async function setWorkingHoursAction(
  input: SetWorkingHoursInput,
): Promise<ActionResult<void, "overlapping_ranges">> {
  return setWorkingHours(input);
}

export async function addTimeOffAction(
  input: AddTimeOffInput,
): Promise<ActionResult<{ id: string }>> {
  return addTimeOff(input);
}

export async function deleteTimeOffAction(input: { id: string }): Promise<ActionResult> {
  return deleteTimeOff(input);
}

/** FormData fields: "staffId", "file" (WebP, ≤ 256×256, ≤ 300 KB). */
export async function uploadStaffPhotoAction(
  formData: FormData,
): Promise<ActionResult<{ url: string }, UploadError>> {
  return uploadStaffPhoto(formData);
}

export async function removeStaffPhotoAction(input: { staffId: string }): Promise<ActionResult> {
  return removeStaffPhoto(input);
}
