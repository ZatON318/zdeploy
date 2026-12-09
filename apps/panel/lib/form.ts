export type FormState = {
  error?: string;
  success?: string;
};

export function readField(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === "string" ? value : "";
}
