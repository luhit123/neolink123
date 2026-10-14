import React from 'react';
import { Unit } from '../types';

interface UnitSelectionProps {
  selectedUnit: Unit;
  onSelectUnit: (unit: Unit) => void;
  availableUnits?: Unit[];
}

const UnitSelection: React.FC<UnitSelectionProps> = ({ selectedUnit, onSelectUnit, availableUnits }) => {
  const unitsToShow = availableUnits || Object.values(Unit);

  return (
    <div className="flex flex-wrap gap-0.5 sm:gap-1 bg-sky-50 p-0.5 sm:p-1 rounded-xl border border-sky-100">
      {unitsToShow.map((unit) => (
        <button
          key={unit}
          onClick={() => onSelectUnit(unit)}
          className={`px-2 sm:px-4 py-1.5 sm:py-2 rounded-lg text-xs sm:text-sm font-semibold transition-all duration-200 ${
            selectedUnit === unit
              ? 'bg-sky-500 text-white shadow-md shadow-sky-500/25'
              : 'text-slate-600 hover:bg-white hover:text-sky-700'
          }`}
        >
          {unit}
        </button>
      ))}
    </div>
  );
};

export default UnitSelection;
