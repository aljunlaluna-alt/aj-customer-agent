import type { LoaderFunctionArgs } from "react-router";
import { authenticate } from "../shopify.server";

/**
 * Build Shopify Customer search query string.
 * Shopify search syntax supports things like:
 * - email:
 * - name:
 * - tag:
 * - orders_count:
 * Country filtering support can vary; we include it and it will just return 0 if unsupported.
 */
function buildCustomerQuery(params: URLSearchParams) {
  const q: string[] = [];

  const search = (params.get("search") ?? "").trim();
  const tag = (params.get("tag") ?? "").trim();
  const country = (params.get("country") ?? "").trim();
  const minOrders = (params.get("minOrders") ?? "").trim();

  if (search) {
    // If it looks like an email, search email; else search name.
    if (search.includes("@")) {
      q.push(`email:${search}`);
    } else {
      // Shopify supports name:... for customers in many cases
      q.push(`name:${search}`);
    }
  }

  if (tag) {
    // quote tags with spaces
    const safeTag = tag.includes(" ") ? `"${tag.replace(/"/g, '\\"')}"` : tag;
    q.push(`tag:${safeTag}`);
  }

  if (country) {
    // May vary by API; harmless if unsupported (it will just return 0 matches).
    const safeCountry = country.includes(" ")
      ? `"${country.replace(/"/g, '\\"')}"`
      : country;
    q.push(`country:${safeCountry}`);
  }

  if (minOrders) {
    const n = Number(minOrders);
    if (!Number.isNaN(n) && n >= 0) {
      q.push(`orders_count:>=${n}`);
    }
  }

  return q.join(" AND ");
}

export async function loader({ request }: LoaderFunctionArgs) {
  const { admin } = await authenticate.admin(request);
  const url = new URL(request.url);

  const firstRaw = url.searchParams.get("first") ?? "25";
  const first = Math.max(1, Math.min(250, Number(firstRaw) || 25)); // Shopify max is typically 250
  const after = url.searchParams.get("after"); // cursor
  const queryString = buildCustomerQuery(url.searchParams);

  const query = `#graphql
    query Customers($first: Int!, $after: String, $query: String) {
      customers(first: $first, after: $after, query: $query) {
        edges {
          cursor
          node {
            id
            email
            firstName
            lastName
            phone
            createdAt
            numberOfOrders
            tags
            defaultAddress {
              address1
              address2
              city
              province
              country
              zip
            }
          }
        }
        pageInfo {
          hasNextPage
        }
      }
    }
  `;

  const resp = await admin.graphql(query, {
    variables: {
      first,
      after: after || null,
      query: queryString || null,
    },
  });

  const json = await resp.json();

  // If Shopify returns GraphQL errors, surface them
  if (json.errors?.length) {
    return new Response(JSON.stringify(json), {
      status: 500,
      headers: { "Content-Type": "application/json" },
    });
  }

  const edges = json?.data?.customers?.edges ?? [];
  const pageInfo = json?.data?.customers?.pageInfo ?? { hasNextPage: false };

  const customers = edges.map((e: any) => {
    const c = e.node;
    const a = c.defaultAddress;
    return {
      id: c.id,
      email: c.email ?? "",
      firstName: c.firstName ?? "",
      lastName: c.lastName ?? "",
      phone: c.phone ?? "",
      createdAt: c.createdAt ?? "",
      ordersCount: c.numberOfOrders ?? 0,
      tags: Array.isArray(c.tags) ? c.tags : [],
      address: a
        ? {
            address1: a.address1 ?? "",
            address2: a.address2 ?? "",
            city: a.city ?? "",
            province: a.province ?? "",
            country: a.country ?? "",
            zip: a.zip ?? "",
          }
        : null,
      cursor: e.cursor, // include cursor for pagination tracking
    };
  });

  const nextCursor = edges.length ? edges[edges.length - 1].cursor : null;

  return Response.json({
    customers,
    pageInfo: {
      hasNextPage: Boolean(pageInfo.hasNextPage),
      nextCursor,
    },
    appliedQuery: queryString,
  });
}
