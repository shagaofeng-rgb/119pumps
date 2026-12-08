import type { Metadata } from "next";
import { Contact } from "@/components/interior/Information";
import { InteriorShell } from "@/components/interior/Shell";
import { getInquirySettings, identity } from "@/config/identity";
import { contactPath, type InteriorPage } from "@/lib/interior";
import { inquiryChoices } from "@/lib/inquiry-products";

const page: InteriorPage = { p: contactPath, t: "contact", name: "Contact us" };

export const metadata: Metadata = {
  title: "Contact us",
  description: "Contact options and pump enquiry resources.",
  alternates: { canonical: contactPath },
  robots: { index: false, follow: false },
};

export default async function ContactPage({ searchParams }: PageProps<"/contact.html">) {
  const { product } = await searchParams;
  const catalog = getInquirySettings() ? await inquiryChoices(product) : undefined;
  const form = catalog ? {
    endpoint: identity.inquiryEndpoint,
    options: catalog.options,
    initialProduct: catalog.model?.p,
    unknownProduct: Boolean(product && !catalog.model),
  } : undefined;

  return <InteriorShell page={page}><Contact page={page} form={form} /></InteriorShell>;
}
