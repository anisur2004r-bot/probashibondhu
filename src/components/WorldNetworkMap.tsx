import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { COUNTRY_SUMMARIES } from '../data/mockData';
import { CountrySummary } from '../types';

// Origin hub: Dhaka, Bangladesh in the 1000x480 schematic projection
const DHAKA = { x: 706, y: 222 };

// Clean simplified continental landmass paths for crisp, fast vector rendering (no external CDN dependency)
const WORLD_PATHS = [
  // North America
  'M80,75 L250,62 L305,98 L280,152 L252,195 L220,228 L195,245 L175,215 L140,185 L100,155 L70,115 Z',
  // Greenland
  'M338,38 L398,35 L408,74 L364,95 L335,72 Z',
  // South America
  'M230,262 L288,272 L322,315 L302,380 L268,432 L248,430 L242,368 L215,315 Z',
  // Europe
  'M465,105 L560,92 L605,120 L585,162 L542,175 L498,175 L472,155 Z',
  // UK
  'M480,128 L496,125 L498,150 L482,152 Z',
  // Africa
  'M472,196 L562,188 L612,235 L605,295 L575,355 L542,395 L512,350 L495,288 L460,248 Z',
  // Asia
  'M582,102 L765,92 L855,125 L880,175 L825,215 L775,260 L748,295 L708,265 L665,248 L620,235 L588,185 Z',
  // Japan
  'M832,162 L852,158 L848,195 L828,198 Z',
  // SE Asia islands
  'M748,288 L792,298 L810,322 L765,318 Z',
  // Australia
  'M795,335 L888,332 L905,388 L855,415 L792,398 Z',
  // New Zealand
  'M925,402 L942,400 L934,430 L918,428 Z',
];

const FEATURED_HUB_CODES = ['GB', 'US', 'CA', 'AE', 'MY', 'AU', 'DE', 'JP'];

const FLOATING_AVATAR_HINTS = [
  {
    name: 'Tanvir',
    city: 'London',
    img: '/src/assets/images/member_tanvir_1798430873762.jpg',
    top: '21%',
    left: '44%',
  },
  {
    name: 'Farhana',
    city: 'Toronto',
    img: '/src/assets/images/member_farhana_1798430875533.jpg',
    top: '18%',
    left: '14%',
  },
  {
    name: 'Rafiq',
    city: 'Tokyo',
    img: '/src/assets/images/member_rafiq_1798430874721.jpg',
    top: '30%',
    left: '79%',
  },
];

export const WorldNetworkMap: React.FC = () => {
  const navigate = useNavigate();
  const featuredHubs = COUNTRY_SUMMARIES.filter((c) => FEATURED_HUB_CODES.includes(c.countryCode));
  const [activeHub, setActiveHub] = useState<CountrySummary>(featuredHubs[0] ?? COUNTRY_SUMMARIES[0]);

  const buildArcPath = (targetX: number, targetY: number) => {
    const midX = (DHAKA.x + targetX) / 2;
    const distance = Math.hypot(targetX - DHAKA.x, targetY - DHAKA.y);
    const lift = Math.min(115, Math.max(36, distance * 0.28));
    const midY = Math.min(DHAKA.y, targetY) - lift;
    return `M ${DHAKA.x} ${DHAKA.y} Q ${midX} ${midY} ${targetX} ${targetY}`;
  };

  return (
    <div className="relative w-full h-full min-h-[340px] lg:min-h-[420px] rounded-xl bg-[#0B2238] border border-[#0B2238] overflow-hidden flex flex-col justify-between p-5 sm:p-6">
      {/* Subtle cartographic coordinate grid */}
      <div
        aria-hidden="true"
        className="absolute inset-0 opacity-[0.09]"
        style={{
          backgroundImage:
            'linear-gradient(to right, #B8E0EC 1px, transparent 1px), linear-gradient(to bottom, #B8E0EC 1px, transparent 1px)',
          backgroundSize: '42px 42px',
        }}
      />

      {/* Top label row */}
      <div className="relative z-10 flex items-center justify-between gap-4">
        <div>
          <p className="font-display text-sm font-semibold text-[#E8E5D9]">
            Global Diaspora Network
          </p>
          <p className="font-mono text-[11px] text-[#B8E0EC]/75 mt-0.5">
            Select a hub to explore counts
          </p>
        </div>
        <span className="text-xs text-[#B8E0EC] font-mono tabular-nums whitespace-nowrap shrink-0">
          64 Countries
        </span>
      </div>

      {/* Main SVG World Map */}
      <div className="relative z-10 my-3 flex-1 flex items-center justify-center">
        <svg
          viewBox="0 0 1000 480"
          className="w-full h-auto max-h-[300px]"
          role="img"
          aria-label="Interactive map connecting Dhaka to Bangladeshi expatriate hubs worldwide"
        >
          {/* Landmasses */}
          <g fill="#163452" stroke="#B8E0EC" strokeOpacity="0.28" strokeWidth="1.1">
            {WORLD_PATHS.map((d, i) => (
              <path key={i} d={d} opacity="0.95" />
            ))}
          </g>

          {/* Geodesic connection arcs from Dhaka */}
          <g fill="none">
            {featuredHubs.map((hub) => {
              const isSelected = activeHub.countryCode === hub.countryCode;
              return (
                <path
                  key={`arc-${hub.countryCode}`}
                  d={buildArcPath(hub.mapX, hub.mapY)}
                  stroke={isSelected ? '#B8E0EC' : '#E8E5D9'}
                  strokeWidth={isSelected ? 2.1 : 1.05}
                  strokeOpacity={isSelected ? 0.95 : 0.3}
                  strokeDasharray={isSelected ? 'none' : '4 5'}
                  className="transition-all duration-200"
                />
              );
            })}
          </g>

          {/* Dhaka Origin Marker */}
          <g>
            <circle cx={DHAKA.x} cy={DHAKA.y} r="10" fill="#B8E0EC" fillOpacity="0.22" />
            <circle cx={DHAKA.x} cy={DHAKA.y} r="4.5" fill="#E8E5D9" stroke="#B8E0EC" strokeWidth="2" />
            <text
              x={DHAKA.x}
              y={DHAKA.y + 19}
              textAnchor="middle"
              className="fill-[#E8E5D9] text-[12px] font-mono"
            >
              Dhaka
            </text>
          </g>

          {/* Interactive Global Hub Nodes */}
          {featuredHubs.map((hub) => {
            const isSelected = activeHub.countryCode === hub.countryCode;
            return (
              <g
                key={hub.countryCode}
                role="button"
                tabIndex={0}
                aria-label={`${hub.country}: ${hub.memberCount.toLocaleString()} demo members`}
                onClick={() => setActiveHub(hub)}
                onMouseEnter={() => setActiveHub(hub)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setActiveHub(hub);
                  }
                }}
                className="cursor-pointer focus:outline-none"
              >
                <circle
                  cx={hub.mapX}
                  cy={hub.mapY}
                  r={isSelected ? 15 : 10}
                  fill="#B8E0EC"
                  fillOpacity={isSelected ? 0.28 : 0.08}
                />
                <circle
                  cx={hub.mapX}
                  cy={hub.mapY}
                  r={isSelected ? 6 : 4}
                  fill={isSelected ? '#B8E0EC' : '#E8E5D9'}
                  stroke="#0B2238"
                  strokeWidth="1.5"
                />
              </g>
            );
          })}
        </svg>

        {/* Subtle Floating Member Indicators on desktop */}
        <div className="hidden sm:block pointer-events-none">
          {FLOATING_AVATAR_HINTS.map((item) => (
            <div
              key={item.name}
              style={{ top: item.top, left: item.left }}
              className="absolute flex items-center gap-2 rounded-full bg-[#E8E5D9] border border-[#0B2238]/20 pl-1 pr-3 py-1 shadow-lg shadow-black/25"
            >
              <img
                src={item.img}
                alt={item.name}
                referrerPolicy="no-referrer"
                className="h-6 w-6 rounded-full object-cover object-top"
              />
              <span className="font-mono text-[10px] font-medium text-[#0B2238] whitespace-nowrap">
                {item.city}
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* Selected hub interactive summary strip */}
      <div className="relative z-10 flex flex-wrap items-center justify-between gap-3 rounded-lg bg-[#E8E5D9]/8 border border-[#E8E5D9]/16 px-4 py-3">
        <div className="flex items-center gap-3 min-w-0">
          <span className="text-xl leading-none" aria-hidden="true">
            {activeHub.flag}
          </span>
          <div className="min-w-0">
            <p className="text-sm font-semibold text-[#E8E5D9] truncate">{activeHub.country}</p>
            <p className="font-mono text-[11px] text-[#B8E0EC]/75 truncate">
              {activeHub.majorCities.join(' · ')}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-4 shrink-0">
          <div className="text-right tabular-nums">
            <p className="font-mono text-sm font-medium text-[#E8E5D9]">
              {activeHub.memberCount.toLocaleString()}
            </p>
            <p className="font-mono text-[10px] text-[#B8E0EC]/70 uppercase tracking-wider">
              demo
            </p>
          </div>
          <button
            type="button"
            onClick={() => navigate(`/members?country=${encodeURIComponent(activeHub.country)}`)}
            className="rounded-md bg-[#E8E5D9] px-3 py-1.5 font-nav text-sm tracking-wider text-[#0B2238] hover:bg-[#B8E0EC] transition-colors whitespace-nowrap shrink-0"
          >
            Explore
          </button>
        </div>
      </div>
    </div>
  );
};
