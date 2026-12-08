export const contentKinds = ["product", "category", "article"] as const;
export type ContentKind = (typeof contentKinds)[number];
export const sectionByKind: Record<ContentKind, string> = { product: "products", category: "categories", article: "content" };
export const nameByKind: Record<ContentKind, string> = { product: "产品", category: "分类", article: "文章" };

export type ContentDocument = {
  title: string; summary: string; body: string; sku: string; category: string;
  image: string; alt: string; gallery?: string[]; specs?: [string, string][]; sourceUrl?: string;
  seoTitle: string; seoDescription: string; noindex: boolean;
};

export const emptyContent: ContentDocument = {
  title: "", summary: "", body: "", sku: "", category: "", image: "", alt: "",
  seoTitle: "", seoDescription: "", noindex: false,
};

export const mediaPathFormat = /^\/managed-media\/([0-9a-f-]{36})$/i;
export const publicContentTag = "published-119pumps";
