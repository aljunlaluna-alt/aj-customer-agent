import { useEffect, useMemo, useState } from "react";
import type { LoaderFunctionArgs } from "react-router";
import { authenticate } from "../shopify.server";

type Address = {
  address1: string;
  address2: string;
  city: string;
  province: string;
  country: string;
  zip: string;
};

type Customer = {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  phone: string;
  ordersCount: number;
  tags: string[];
  address: Address | null;
  cursor: string;
};

export const loader = async ({ request }: LoaderFunctionArgs) => {
  await authenticate.admin(request);
  return null;
};

function formatAddress(a: Address | null) {
  if (!a) return "-";
  const parts = [a.address1, a.address2, a.city, a.province, a.country, a.zip].filter(Boolean);
  return parts.length ? parts.join(", ") : "-";
}

export default function AppIndex() {
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Controls
  const [pageSize, setPageSize] = useState<25 | 50>(25);
  const [search, setSearch] = useState("");
  const [tag, setTag] = useState("");
  const [country, setCountry] = useState("");
  const [minOrders, setMinOrders] = useState("");

  // Cursor pagination state
  const [cursorStack, setCursorStack] = useState<string[]>([]); // history of cursors for Prev
  const [currentAfter, setCurrentAfter] = useState<string | null>(null);
  const [hasNextPage, setHasNextPage] = useState(false);
  const [nextCursor, setNextCursor] = useState<string | null>(null);

  const queryParams = useMemo(() => {
    const params = new URLSearchParams();
    params.set("first", String(pageSize));
    if (currentAfter) params.set("after", currentAfter);

    if (search.trim()) params.set("search", search.trim());
    if (tag.trim()) params.set("tag", tag.trim());
    if (country.trim()) params.set("country", country.trim());
    if (minOrders.trim()) params.set("minOrders", minOrders.trim());

    return params.toString();
  }, [pageSize, currentAfter, search, tag, country, minOrders]);

  async function loadCustomers() {
    try {
      setLoading(true);
      setError(null);

      const res = await fetch(`/api/customers?${queryParams}`);
      const text = await res.text();

      if (!res.ok) {
        setError(`GET /api/customers failed: ${res.status}\n${text}`);
        setCustomers([]);
        setHasNextPage(false);
        setNextCursor(null);
        return;
      }

      const data = JSON.parse(text);
      setCustomers(data.customers ?? []);

      const pi = data.pageInfo ?? {};
      setHasNextPage(Boolean(pi.hasNextPage));
      setNextCursor(pi.nextCursor ?? null);
    } catch (e: any) {
      setError(`GET /api/customers error: ${e?.message ?? String(e)}`);
      setCustomers([]);
      setHasNextPage(false);
      setNextCursor(null);
    } finally {
      setLoading(false);
    }
  }

  // initial + whenever query params change
  useEffect(() => {
    loadCustomers();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queryParams]);

  function applyFilters() {
    // Reset pagination when changing filters
    setCursorStack([]);
    setCurrentAfter(null);
  }

  function goNext() {
    if (!hasNextPage || !nextCursor) return;
    setCursorStack((prev) => [...prev, currentAfter ?? ""]); // store current cursor (empty for first page)
    setCurrentAfter(nextCursor);
  }

  function goPrev() {
    setCursorStack((prev) => {
      if (prev.length === 0) return prev;
      const newStack = [...prev];
      const prevAfter = newStack.pop()!;
      setCurrentAfter(prevAfter || null);
      return newStack;
    });
  }

  async function downloadCustomersCsv() {
    try {
      setError(null);

      // OPTIONAL: export with same filters (no pagination cursor)
      const params = new URLSearchParams();
      if (search.trim()) params.set("search", search.trim());
      if (tag.trim()) params.set("tag", tag.trim());
      if (country.trim()) params.set("country", country.trim());
      if (minOrders.trim()) params.set("minOrders", minOrders.trim());

      const res = await fetch(`/api/customers/export?${params.toString()}`);
      if (!res.ok) {
        const text = await res.text();
        setError(`GET /api/customers/export failed: ${res.status}\n${text}`);
        alert("Download failed. See error on page.");
        return;
      }

      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "customers.csv";
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);
    } catch (e: any) {
      setError(`CSV download error: ${e?.message ?? String(e)}`);
      alert("Download error. See error on page.");
    }
  }

  return (
    <div style={{ padding: 16 }}>
      <h1>Customers</h1>

      {/* Controls */}
      <div style={{ display: "flex", gap: 12, flexWrap: "wrap", marginBottom: 12 }}>
        <label>
          Page size:&nbsp;
          <select
            value={pageSize}
            onChange={(e) => setPageSize(Number(e.target.value) as 25 | 50)}
          >
            <option value={25}>25</option>
            <option value={50}>50</option>
          </select>
        </label>

        <label>
          Search (email/name):&nbsp;
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="e.g. john or john@email.com"
          />
        </label>

        <label>
          Tag:&nbsp;
          <input
            value={tag}
            onChange={(e) => setTag(e.target.value)}
            placeholder='e.g. VIP'
          />
        </label>

        <label>
          Country:&nbsp;
          <input
            value={country}
            onChange={(e) => setCountry(e.target.value)}
            placeholder="e.g. Philippines"
          />
        </label>

        <label>
          Min orders:&nbsp;
          <input
            value={minOrders}
            onChange={(e) => setMinOrders(e.target.value)}
            placeholder="e.g. 3"
            inputMode="numeric"
          />
        </label>

        <button onClick={applyFilters}>Apply</button>

        <button onClick={downloadCustomersCsv}>Download CSV</button>
      </div>

      {error && (
        <pre style={{ color: "red", whiteSpace: "pre-wrap", marginTop: 12 }}>
          {error}
        </pre>
      )}

      {/* Pagination buttons */}
      <div style={{ display: "flex", gap: 8, margin: "12px 0" }}>
        <button onClick={goPrev} disabled={cursorStack.length === 0 || loading}>
          Prev
        </button>
        <button onClick={goNext} disabled={!hasNextPage || loading}>
          Next
        </button>
        <span style={{ alignSelf: "center" }}>
          Showing {customers.length} customers
        </span>
      </div>

      {loading ? (
        <p>Loading customers...</p>
      ) : (
        <table border={1} cellPadding={6}>
          <thead>
            <tr>
              <th>Email</th>
              <th>Name</th>
              <th>Phone</th>
              <th>Orders</th>
              <th>Tags</th>
              <th>Address</th>
            </tr>
          </thead>
          <tbody>
            {customers.map((c) => (
              <tr key={c.id}>
                <td>{c.email}</td>
                <td>
                  {c.firstName} {c.lastName}
                </td>
                <td>{c.phone || "-"}</td>
                <td>{c.ordersCount}</td>
                <td>{(c.tags ?? []).join(", ")}</td>
                <td>{formatAddress(c.address)}</td>
              </tr>
            ))}
            {customers.length === 0 && (
              <tr>
                <td colSpan={6} style={{ textAlign: "center" }}>
                  No customers found.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      )}
    </div>
  );
}
