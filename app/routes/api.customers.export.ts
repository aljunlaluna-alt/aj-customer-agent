import type { LoaderFunctionArgs } from "react-router";
import { authenticate } from "../shopify.server";

function csvEscape(v: unknown) {
  if (v === null || v === undefined) return "";
  const s = String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function formatAddress(a: any) {
  if (!a) return "";
  const parts = [a.address1, a.address2, a.city, a.province, a.country, a.zip].filter(Boolean);
  return parts.join(", ");
}

function buildCustomerQuery(params: URLSearchParams) {
  const q: string[] = [];

  const search = (params.get("search") ?? "").trim();
  const tag = (params.get("tag") ?? "").trim();
  const country = (params.get("country") ?? "").trim();
  const minOrders = (params.get("minOrders") ?? "").trim();

  if (search) {
    if (search.includes("@")) {
      q.push(`email:${search}`);
    } else {
      q.push(`name:${search}`);
    }
  }

  if (tag) {
    const safeTag = tag.includes(" ") ? `"${tag.replace(/"/g, '\\"')}"` : tag;
    q.push(`tag:${safeTag}`);
  }

  if (country) {
    // Note: support can vary by Shopify API/version. If unsupported, it may return 0 matches.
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
        pageInfo { hasNextPage }
      }
    }
  `;

  const first = 100;
  let after: string | null = null;
  let hasNextPage = true;

  const rows: any[] = [];

  while (hasNextPage) {
    const resp = await admin.graphql(query, {
      variables: {
        first,
        after,
        query: queryString || null,
      },
    });

    const json = await resp.json();

    // Surface GraphQL errors clearly (helps debugging permissions / search syntax)
    if (json.errors?.length) {
      return new Response(JSON.stringify(json, null, 2), {
        status: 500,
        headers: { "Content-Type": "application/json" },
      });
    }

    const edges = json?.data?.customers?.edges ?? [];
    const pageInfo = json?.data?.customers?.pageInfo;

    for (const e of edges) {
      const c = e.node;
      rows.push({
        id: c.id,
        email: c.email ?? "",
        first_name: c.firstName ?? "",
        last_name: c.lastName ?? "",
        phone: c.phone ?? "",
        created_at: c.createdAt ?? "",
        orders_count: c.numberOfOrders ?? 0,
        tags: Array.isArray(c.tags) ? c.tags.join(" | ") : "",
        address: formatAddress(c.defaultAddress),
      });
    }

    hasNextPage = Boolean(pageInfo?.hasNextPage);
    after = edges.length ? edges[edges.length - 1].cursor : null;

    // Optional safety cap (uncomment for huge stores)
    // if (rows.length >= 100000) break;
  }

  const header = [
    "id",
    "email",
    "first_name",
    "last_name",
    "phone",
    "created_at",
    "orders_count",
    "tags",
    "address",
  ];

  const csv =
    header.join(",") +
    "\n" +
    rows.map((r) => header.map((h) => csvEscape((r as any)[h])).join(",")).join("\n");

  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": 'attachment; filename="customers.csv"',
      "Cache-Control": "no-store",
    },
  });
}
