import data from "@/data/archived-image-variants.json";

const variants: Record<string, { preview: string; detail: string }> = data;

export function archiveImage(src: string, variant: "preview" | "detail" = "preview") {
  return variants[src]?.[variant] ?? src;
}
