import Link from "next/link";
import type { ComponentProps } from "react";
import { listingLinkRel } from "@/lib/event-filters";

/**
 * A link to a listing URL (`buildListingHref`). The same as a plain Link,
 * except that a filtered view is marked nofollow for crawlers.
 */
export default function ListingLink({
  href,
  ...props
}: Omit<ComponentProps<typeof Link>, "href" | "rel"> & { href: string }) {
  return <Link href={href} rel={listingLinkRel(href)} {...props} />;
}
