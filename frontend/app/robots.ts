import type { MetadataRoute } from "next";

/**
 * This is an internal business app (point of sale + back office), so it is kept
 * out of search engines by default. Change `disallow` to a path list if you do
 * want it indexed.
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: "*", disallow: "/" },
  };
}
