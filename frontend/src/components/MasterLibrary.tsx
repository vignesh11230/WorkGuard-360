import { useEffect, useMemo, useState } from 'react';
import {
  LibraryBig,
  Search,
  RefreshCw,
  PackageCheck,
  Archive,
  Layers,
  FileCheck2,
  FolderOpen
} from 'lucide-react';
import { authHeaders } from '../utils/auth';
import './MasterLibrary.css';

type Master = {
  master_id: string;
  product_id: string;
  request_id: string;
  request_number: string;
  customer: string;
  product: string;
  print_method: string;
  artwork_revision: number;
  sample_revision: number;
  sample_method: string;
  material_details: string;
  finishing_details: string;
  requested_quantity: number;
  prepared_quantity: number;
  master_status: string;
  filed_at: string;
};

const API = '/api/pre-order/master-library';

const methods: Record<string, string> = {
  OP: 'Offset printing',
  DP: 'Digital printing',
  WL: 'Woven labels'
};

const pretty = (value?: string) =>
  (value || 'Not recorded').replace(/_/g, ' ');

export default function MasterLibrary() {
  const [rows, setRows] = useState<Master[]>([]);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('all');
  const [selected, setSelected] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    const controller = new AbortController();

    async function load() {
      setLoading(true);
      setError('');

      try {
        const response = await fetch(API, {
          headers: authHeaders(),
          signal: controller.signal
        });

        if (!response.ok) {
          throw new Error(
            `Master Library request failed (${response.status})`
          );
        }

        const data = await response.json();

        if (!Array.isArray(data)) {
          throw new Error('Invalid Master Library response');
        }

        setRows(data);
      } catch (e) {
        if (!controller.signal.aborted) {
          setError(
            e instanceof Error ? e.message : String(e)
          );
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    }

    void load();

    return () => controller.abort();
  }, [refresh]);

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();

    return rows.filter(row => {
      const matchesStatus =
        filter === 'all' ||
        row.master_status === filter;

      const matchesSearch = [
        row.customer,
        row.product,
        row.request_number,
        row.master_id
      ]
        .join(' ')
        .toLowerCase()
        .includes(q);

      return matchesStatus && matchesSearch;
    });
  }, [rows, search, filter]);

  const item =
    visible.find(
      row => String(row.master_id) === selected
    ) || visible[0];

  const metrics = [
    {
      key: 'all',
      label: 'Total masters',
      value: rows.length,
      Icon: Layers
    },
    {
      key: 'ready_for_po',
      label: 'Ready for PO',
      value: rows.filter(
        row => row.master_status === 'ready_for_po'
      ).length,
      Icon: PackageCheck
    },
    {
      key: 'archived',
      label: 'Archived',
      value: rows.filter(
        row => row.master_status === 'archived'
      ).length,
      Icon: Archive
    }
  ];

  return (
    <section className="ml-root">

      <div className="ml-header">
        <div className="ml-heading">
          <div className="ml-icon">
            <LibraryBig size={23} />
          </div>

          <div>
            <h3>Master Library</h3>
            <p>
              Approved artwork, master samples
              and production references
            </p>
          </div>
        </div>

        <button
          type="button"
          disabled={loading}
          onClick={() => setRefresh(v => v + 1)}
        >
          <RefreshCw
            size={15}
            className={loading ? 'ml-spin' : ''}
          />
          Refresh
        </button>
      </div>

      {error && (
        <div className="ml-error" role="alert">
          {error}
        </div>
      )}

      <div className="ml-metrics">
        {metrics.map(({ key, label, value, Icon }) => (
          <button
            type="button"
            key={key}
            className={
              filter === key ? 'ml-selected' : ''
            }
            onClick={() => setFilter(key)}
          >
            <div className="ml-metric-icon">
              <Icon size={21} />
            </div>

            <div>
              <small>{label}</small>
              <strong>
                {loading && !rows.length ? '—' : value}
              </strong>
            </div>
          </button>
        ))}
      </div>

      <div className="ml-search">
        <Search size={18} />

        <input
          value={search}
          onChange={e => setSearch(e.target.value)}
          placeholder="Search customer, product or request number..."
          aria-label="Search Master Library"
        />

        <small>{visible.length} records</small>
      </div>

      <div className="ml-workspace">

        <div className="ml-list">

          <div className="ml-list-heading">
            <h4>Master records</h4>
            <span>{visible.length}</span>
          </div>

          {visible.map(row => (
            <button
              type="button"
              key={row.master_id}
              className={
                item?.master_id === row.master_id
                  ? 'ml-selected'
                  : ''
              }
              onClick={() =>
                setSelected(String(row.master_id))
              }
            >
              <small>
                MASTER-{String(row.master_id).padStart(4, '0')}
              </small>

              <strong>{row.product}</strong>
              <span>{row.customer}</span>

              <small>
                {row.request_number}
              </small>

              <div className="ml-tags">
                <span>Artwork V{row.artwork_revision}</span>
                <span>Sample S{row.sample_revision}</span>
              </div>
            </button>
          ))}

          {!visible.length && (
            <div className="ml-empty">
              <FolderOpen size={30} />
              {loading
                ? 'Loading master records...'
                : 'No master records found'}
            </div>
          )}

        </div>

        <div className="ml-detail">

          {item ? (
            <>
              <div className="ml-detail-heading">
                <div>
                  <small>{item.request_number}</small>
                  <h3>{item.product}</h3>
                  <p>{item.customer}</p>
                </div>

                <span
                  className={
                    item.master_status === 'ready_for_po'
                      ? 'ml-status ml-ready'
                      : 'ml-status'
                  }
                >
                  {pretty(item.master_status)}
                </span>
              </div>

              <div className="ml-revisions">

                <div>
                  <FileCheck2 size={23} />
                  <small>Approved artwork</small>
                  <strong>V{item.artwork_revision}</strong>
                </div>

                <div>
                  <PackageCheck size={23} />
                  <small>Master sample</small>
                  <strong>S{item.sample_revision}</strong>
                </div>

              </div>

              <h4>Production specifications</h4>

              <div className="ml-fields">

                <Field
                  label="Printing method"
                  value={
                    methods[item.print_method] ||
                    item.print_method
                  }
                />

                <Field
                  label="Sample method"
                  value={item.sample_method}
                />

                <Field
                  label="Material details"
                  value={item.material_details}
                />

                <Field
                  label="Finishing details"
                  value={item.finishing_details}
                />

                <Field
                  label="Requested sample quantity"
                  value={item.requested_quantity}
                />

                <Field
                  label="Prepared sample quantity"
                  value={item.prepared_quantity}
                />

                <Field
                  label="Master ID"
                  value={item.master_id}
                />

                <Field
                  label="Filed date"
                  value={
                    item.filed_at
                      ? new Date(
                          item.filed_at
                        ).toLocaleString('en-IN')
                      : ''
                  }
                />

              </div>

              <div className="ml-next">
                <PackageCheck size={22} />

                <div>
                  <strong>
                    {item.master_status === 'ready_for_po'
                      ? 'Ready for purchase order'
                      : pretty(item.master_status)}
                  </strong>

                  <p>
                    Approved revisions will be linked to the production order.
                  </p>
                  {item.master_status === 'ready_for_po' && (
                    <button type="button" onClick={() => window.location.assign('/production/orders?master_id=' + encodeURIComponent(String(item.master_id)))}>
                      Convert to NLP Order
                    </button>
                  )}
                </div>
              </div>
            </>
          ) : (
            <div className="ml-empty">
              <LibraryBig size={36} />
              Select a master record to view details
            </div>
          )}

        </div>
      </div>
    </section>
  );
}

function Field({
  label,
  value
}: {
  label: string;
  value?: string | number | null;
}) {
  return (
    <div className="ml-field">
      <small>{label}</small>
      <strong>
        {value === null ||
        value === undefined ||
        value === ''
          ? 'Not recorded'
          : value}
      </strong>
    </div>
  );
}
