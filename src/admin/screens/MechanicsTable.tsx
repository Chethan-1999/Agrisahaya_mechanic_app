import { RefreshCw, Search } from 'lucide-react';
import { useMemo, useState } from 'react';

import { isWorkingStatus } from '../../../functions/src/shared/technicianStatus';
import { PullToRefresh } from '../../components/PullToRefresh';
import type { Mechanic } from '../../types';

// Records from before approval and deactivation were removed can still say `pending` or `inactive`; they work exactly
// like `active`, so they show as it.
const statusLabel = (status: Mechanic['status']) => (isWorkingStatus(status) ? 'active' : status);

export function MechanicsTable({ mechanics, onEdit, onRefresh, onView }: { mechanics: Mechanic[]; onEdit: (mechanic: Mechanic) => void; onRefresh: () => Promise<void>; onView: (mechanic: Mechanic) => void }) {
  const [search, setSearch] = useState('');
  const query = search.trim().toLowerCase();

  const filtered = useMemo(() => mechanics.filter((mechanic) => {
    if (!query) return true;
    const searchText = [
      mechanic.fullName,
      mechanic.phoneNumber,
      mechanic.village,
      mechanic.district,
      mechanic.state,
      mechanic.pincode,
      statusLabel(mechanic.status),
      mechanic.experience,
      mechanic.machineExpertise,
    ].join(' ').toLowerCase();
    return searchText.includes(query);
  }), [mechanics, query]);

  return (
    <PullToRefresh onRefresh={onRefresh}>
    <section>
      <div className="mechanics-toolbar">
        <label className="admin-job-search mechanics-search" aria-label="Search mechanics">
          <Search size={18} aria-hidden="true" />
          <input onChange={(event) => setSearch(event.target.value)} placeholder="Search mechanics" type="search" value={search} />
        </label>
        <button className="secondary refresh-button mechanics-refresh-button" onClick={() => void onRefresh()} type="button">
          <RefreshCw size={15} aria-hidden="true" />Refresh
        </button>
      </div>
      <div className="table-wrap">
        <table className="mechanics-table">
          <thead><tr><th>Name</th><th>Phone Number</th><th>Village</th><th>District</th><th>Experience</th><th className="mechanics-status-column">Status</th><th className="mechanics-actions-column">Actions</th></tr></thead>
          <tbody>
            {filtered.map((mechanic) => (
              <tr key={mechanic.id}>
                <td>{mechanic.fullName}</td><td>{mechanic.phoneNumber}</td><td>{mechanic.village}</td><td>{mechanic.district}</td><td>{mechanic.experience}</td>
                <td className="mechanics-status-column"><span className={`pill ${statusLabel(mechanic.status)}`}>{statusLabel(mechanic.status)}</span></td>
                <td className="mechanics-actions-column">
                  <div className="actions mechanics-table-actions">
                    <button onClick={() => onView(mechanic)}>View</button>
                    <button onClick={() => onEdit(mechanic)}>Edit</button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {filtered.length === 0 && <p className="empty">No mechanics found.</p>}
      </div>
    </section>
    </PullToRefresh>
  );
}
