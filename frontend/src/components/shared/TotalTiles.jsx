import React from 'react';

/** A row of labelled figures. `tiles`: [{ label, value, note }] */
export function TotalTiles({ tiles }) {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
      {tiles.map((tile) => (
        <div key={tile.label} className="p-3 bg-white border border-[#D9D6CF] rounded-lg">
          <p className="text-[11px] text-[#667085]">{tile.label}</p>
          <p className="text-lg font-bold font-mono text-[#06244B]">{tile.value}</p>
          {tile.note && <p className="text-[11px] text-[#667085]">{tile.note}</p>}
        </div>
      ))}
    </div>
  );
}
