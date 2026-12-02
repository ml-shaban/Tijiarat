import { ApiError, networkError } from "./error";

export const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];

/** Direct upload to storage with a presigned POST: all signed fields first, the file last. */
export async function uploadToStorage(upload: { url: string; fields: Record<string, string> }, file: Blob): Promise<void> {
  const form = new FormData();
  for (const [key, value] of Object.entries(upload.fields)) form.append(key, value);
  form.append("file", file);
  let res: Response;
  try {
    res = await fetch(upload.url, { method: "POST", body: form });
  } catch {
    throw networkError();
  }
  if (!res.ok) throw new ApiError("The image upload was refused. Try a smaller JPG, PNG or WebP.", res.status, "BAD_REQUEST");
}
