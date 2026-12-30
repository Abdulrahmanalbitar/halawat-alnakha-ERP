import { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { OrbitControls, RoundedBox, ContactShadows, Environment, Lightformer, Html } from '@react-three/drei';
import * as THREE from 'three';
import { arCartons } from '../../lib/ar';
import { fmtDate } from '../../lib/dates';
import { trailerLivery, cartonTexture } from './texture';
import { TruckSVG } from './TruckSVG';
import { expColor } from './colors';
import { daysText } from '../common';

export interface PalletVis {
  id: string;
  productId: string;
  name: string;
  lot: string;
  cartons: number;
  expiryDate: string;
  /** Unknown until someone writes the expiry date. */
  daysLeft?: number;
  color: string;
  color2: string;
}
export type ColorMode = 'product' | 'expiry';
/** The most pallets that are drawn: two rows of seventeen fill the floor. */
const FLOOR = 34;

const WHITE = new THREE.MeshPhysicalMaterial({
  color: '#FBF9F4',
  roughness: 0.28,
  metalness: 0.05,
  clearcoat: 1,
  clearcoatRoughness: 0.12,
});
const PANEL = new THREE.MeshPhysicalMaterial({ color: '#EDEAE4', roughness: 0.4, metalness: 0.05, clearcoat: 0.6 });
const DARK = new THREE.MeshStandardMaterial({ color: '#26232B', roughness: 0.6, metalness: 0.35 });
const BLACK = new THREE.MeshPhysicalMaterial({ color: '#0F0E12', roughness: 0.25, metalness: 0.3, clearcoat: 0.8 });
const CHROME = new THREE.MeshStandardMaterial({ color: '#D8D8DC', roughness: 0.2, metalness: 0.9 });
const GLASS = new THREE.MeshPhysicalMaterial({
  color: '#0E1420',
  roughness: 0.04,
  metalness: 0.35,
  clearcoat: 1,
  clearcoatRoughness: 0.02,
});
const TIRE = new THREE.MeshStandardMaterial({ color: '#1B1A1E', roughness: 0.92 });
const RIM = new THREE.MeshStandardMaterial({ color: '#A9ABB3', roughness: 0.3, metalness: 0.85 });
const PLUM = new THREE.MeshPhysicalMaterial({ color: '#4A1642', roughness: 0.3, metalness: 0.15, clearcoat: 1 });
const LILAC = new THREE.MeshStandardMaterial({ color: '#C4A2D5', roughness: 0.4 });
const LIGHT = new THREE.MeshStandardMaterial({ color: '#FFFFFF', emissive: '#FFF6E0', emissiveIntensity: 1.6 });
const TAIL = new THREE.MeshStandardMaterial({ color: '#B3121B', emissive: '#E01822', emissiveIntensity: 0.8 });
const AMBER = new THREE.MeshStandardMaterial({ color: '#E8A33A', emissive: '#E8A33A', emissiveIntensity: 0.6 });
const WOOD = new THREE.MeshStandardMaterial({ color: '#A57A4E', roughness: 0.9 });
type V2 = [number, number];
const poly = (pts: V2[]) => {
  const s = new THREE.Shape();
  pts.forEach(([x, y], i) => (i ? s.lineTo(x, y) : s.moveTo(x, y)));
  s.closePath();
  return s;
};
/** Extrudes a side profile across the vehicle width, centred on z. */
function extrude(shape: THREE.Shape, width: number, bevel = 0.05) {
  const g = new THREE.ExtrudeGeometry(shape, {
    depth: width - bevel * 2,
    bevelEnabled: bevel > 0,
    bevelSize: bevel,
    bevelThickness: bevel,
    bevelSegments: 5,
    curveSegments: 28,
  });
  g.translate(0, 0, -(width - bevel * 2) / 2);
  return g;
}
/** High-roof cab-over profile with raked windscreen, curved roof and a wheel arch. */
function cabShape() {
  const s = new THREE.Shape();
  s.moveTo(-2.32, 1.02);
  s.lineTo(-1.76, 1.02);
  s.absarc(-1.15, 0.6, 0.74, Math.PI - 0.6, 0.6, true);
  s.lineTo(-0.42, 0.98);
  s.lineTo(0.02, 0.98);
  s.quadraticCurveTo(0.1, 1.5, 0.08, 2.2);
  s.lineTo(-0.2, 3.36);
  s.quadraticCurveTo(-0.3, 3.78, -0.72, 3.94);
  s.quadraticCurveTo(-1.2, 4.1, -2.32, 4.1);
  s.closePath();
  return s;
}
const rake = Math.atan(0.28 / 1.16);

function Wheel({ x, z, dual = false, spin }: { x: number; z: number; dual?: boolean; spin: React.MutableRefObject<number> }) {
  const g = useRef<THREE.Group>(null);
  useFrame(() => {
    if (g.current) g.current.rotation.z = -spin.current;
  });
  const w = dual ? 0.6 : 0.36,
    o = z > 0 ? 1 : -1;
  return (
    <group position={[x, 0.53, z]}>
      <group ref={g}>
        <mesh material={TIRE} rotation={[Math.PI / 2, 0, 0]} castShadow>
          <cylinderGeometry args={[0.5, 0.5, w, 44]} />
        </mesh>
        <mesh material={TIRE} position={[0, 0, o * (w / 2 - 0.05)]}>
          <torusGeometry args={[0.44, 0.085, 14, 44]} />
        </mesh>
        <mesh material={BLACK} position={[0, 0, o * (w / 2 + 0.004)]} rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[0.35, 0.35, 0.02, 40]} />
        </mesh>
        <mesh material={RIM} position={[0, 0, o * (w / 2 + 0.01)]}>
          <torusGeometry args={[0.31, 0.028, 10, 44]} />
        </mesh>
        <mesh material={RIM} position={[0, 0, o * (w / 2 + 0.012)]} rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[0.25, 0.29, 0.03, 40]} />
        </mesh>
        {Array.from({ length: 10 }).map((_, i) => {
          const a = (i / 10) * Math.PI * 2;
          return (
            <mesh
              key={i}
              material={CHROME}
              position={[Math.cos(a) * 0.17, Math.sin(a) * 0.17, o * (w / 2 + 0.035)]}
              rotation={[Math.PI / 2, 0, 0]}
            >
              <cylinderGeometry args={[0.018, 0.018, 0.03, 8]} />
            </mesh>
          );
        })}
        {Array.from({ length: 5 }).map((_, i) => {
          const a = (i / 5) * Math.PI * 2 + 0.3;
          return (
            <mesh
              key={i}
              material={BLACK}
              position={[Math.cos(a) * 0.225, Math.sin(a) * 0.225, o * (w / 2 + 0.028)]}
              rotation={[Math.PI / 2, 0, 0]}
            >
              <cylinderGeometry args={[0.03, 0.03, 0.01, 12]} />
            </mesh>
          );
        })}
        <mesh material={CHROME} position={[0, 0, o * (w / 2 + 0.05)]} rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[0.085, 0.1, 0.09, 20]} />
        </mesh>
      </group>
    </group>
  );
}

function Tractor({ spin }: { spin: React.MutableRefObject<number> }) {
  const geo = useMemo(
    () => ({
      cab: extrude(cabShape(), 2.46, 0.09),
      win: new THREE.ShapeGeometry(
        poly([
          [-1.5, 2.34],
          [-0.2, 2.34],
          [-0.42, 3.28],
          [-1.5, 3.28],
        ]),
      ),
      quarter: new THREE.ShapeGeometry(
        poly([
          [-2.1, 2.55],
          [-1.72, 2.55],
          [-1.72, 3.2],
          [-2.1, 3.2],
        ]),
      ),
      door: new THREE.BufferGeometry().setFromPoints(
        [
          [-1.62, 1.35],
          [-1.62, 3.38],
          [-0.34, 3.38],
          [-0.06, 2.2],
          [-0.06, 1.72],
          [-0.38, 1.35],
          [-1.62, 1.35],
        ].map(([x, y]) => new THREE.Vector3(x, y, 0)),
      ),
      swoosh: new THREE.ShapeGeometry(
        (() => {
          const s = new THREE.Shape();
          s.moveTo(-2.32, 1.32);
          s.bezierCurveTo(-1.6, 1.95, -0.8, 1.55, 0.0, 2.08);
          s.lineTo(0.0, 1.72);
          s.bezierCurveTo(-0.8, 1.2, -1.5, 1.5, -2.32, 1.04);
          s.closePath();
          return s;
        })(),
      ),
      line: new THREE.ShapeGeometry(
        (() => {
          const s = new THREE.Shape();
          s.moveTo(-2.32, 1.42);
          s.bezierCurveTo(-1.6, 2.05, -0.8, 1.65, 0.0, 2.18);
          s.lineTo(0.0, 2.12);
          s.bezierCurveTo(-0.8, 1.59, -1.6, 1.99, -2.32, 1.36);
          s.closePath();
          return s;
        })(),
      ),
      bumper: extrude(
        (() => {
          const s = new THREE.Shape();
          s.moveTo(-0.44, 0.42);
          s.lineTo(0.02, 0.4);
          s.quadraticCurveTo(0.16, 0.44, 0.15, 0.72);
          s.lineTo(0.12, 1.06);
          s.lineTo(-0.42, 1.06);
          s.closePath();
          return s;
        })(),
        2.5,
        0.05,
      ),
      fairing: extrude(
        poly([
          [-2.95, 1.1],
          [-2.36, 1.02],
          [-2.36, 3.95],
          [-2.75, 3.85],
        ]),
        0.06,
        0.012,
      ),
      skirt: extrude(
        poly([
          [-4.05, 0.5],
          [-1.98, 0.5],
          [-1.86, 1.02],
          [-4.05, 1.02],
        ]),
        0.06,
        0.015,
      ),
    }),
    [],
  );
  const lineMat = useMemo(() => new THREE.LineBasicMaterial({ color: '#8C8791' }), []);
  return (
    <group>
      <mesh material={DARK} position={[-3.1, 0.86, 0]} castShadow>
        <boxGeometry args={[5.6, 0.26, 0.95]} />
      </mesh>
      <mesh material={DARK} position={[-4.8, 1.12, 0]}>
        <cylinderGeometry args={[0.6, 0.75, 0.16, 32]} />
      </mesh>
      <mesh geometry={geo.cab} material={WHITE} castShadow />
      <mesh geometry={geo.bumper} material={PANEL} castShadow />
      {/* windscreen, visor, wipers */}
      <group position={[0.0, 2.8, 0]} rotation={[0, 0, rake]}>
        <RoundedBox args={[0.06, 1.12, 2.26]} radius={0.03} position={[0.06, 0, 0]} material={GLASS} />
        {[0.55, -0.35].map(z => (
          <mesh key={z} material={BLACK} position={[0.1, -0.33, z]} rotation={[0.95, 0, 0]}>
            <boxGeometry args={[0.015, 0.75, 0.02]} />
          </mesh>
        ))}
      </group>
      <RoundedBox args={[0.3, 0.04, 2.3]} radius={0.018} position={[-0.02, 3.5, 0]} rotation={[0, 0, -0.5]} material={BLACK} />
      {[-0.8, -0.27, 0.27, 0.8].map(z => (
        <mesh key={z} material={LIGHT} position={[-0.26, 3.79, z]} rotation={[0, 0, 0.9]}>
          <boxGeometry args={[0.03, 0.05, 0.2]} />
        </mesh>
      ))}
      {/* black grille mask with slats and the brand emblem */}
      <RoundedBox args={[0.07, 1.0, 1.72]} radius={0.03} position={[0.15, 1.66, 0]} material={BLACK} />
      {Array.from({ length: 5 }).map((_, i) => (
        <RoundedBox
          key={i}
          args={[0.05, 0.05, 1.56]}
          radius={0.015}
          position={[0.19, 1.3 + i * 0.15, 0]}
          material={i === 4 ? CHROME : DARK}
        />
      ))}
      <mesh material={PLUM} position={[0.21, 2.03, 0]} rotation={[0, 0, Math.PI / 2]}>
        <cylinderGeometry args={[0.13, 0.13, 0.03, 36]} />
      </mesh>
      <mesh material={CHROME} position={[0.21, 2.03, 0]} rotation={[0, Math.PI / 2, 0]}>
        <torusGeometry args={[0.135, 0.014, 10, 40]} />
      </mesh>
      {/* headlights: dark housing, LED core, daytime strip */}
      {[1, -1].map(s => (
        <group key={s}>
          <RoundedBox args={[0.14, 0.27, 0.56]} radius={0.04} position={[0.15, 0.86, s * 0.94]} material={BLACK} />
          {[0.8, 0.98].map(z => (
            <mesh key={z} material={LIGHT} position={[0.222, 0.85, s * z]} rotation={[0, 0, Math.PI / 2]}>
              <cylinderGeometry args={[0.055, 0.055, 0.02, 20]} />
            </mesh>
          ))}
          <mesh material={LIGHT} position={[0.222, 0.968, s * 0.94]}>
            <boxGeometry args={[0.015, 0.022, 0.46]} />
          </mesh>
          <mesh material={AMBER} position={[0.2, 0.86, s * 1.18]}>
            <boxGeometry args={[0.04, 0.14, 0.05]} />
          </mesh>
        </group>
      ))}
      <RoundedBox args={[0.06, 0.24, 1.3]} radius={0.02} position={[0.185, 0.64, 0]} material={BLACK} />
      <mesh position={[0.22, 0.64, 0]}>
        <boxGeometry args={[0.01, 0.13, 0.52]} />
        <meshStandardMaterial color="#F5F5F5" roughness={0.6} />
      </mesh>
      {/* sides: glass, door seam, handle, brand swoosh, steps, mirrors */}
      {[1, -1].map(s => (
        <group key={s}>
          <mesh geometry={geo.win} position={[0, 0, s * 1.236]}>
            <primitive object={GLASS.clone()} attach="material" side={THREE.DoubleSide} />
          </mesh>
          <mesh geometry={geo.quarter} position={[0, 0, s * 1.236]}>
            <primitive object={GLASS.clone()} attach="material" side={THREE.DoubleSide} />
          </mesh>
          <primitive object={new THREE.Line(geo.door, lineMat)} position={[0, 0, s * 1.238]} />
          <mesh geometry={geo.swoosh} position={[0, 0, s * 1.236]}>
            <meshPhysicalMaterial color="#4A1642" roughness={0.3} clearcoat={1} side={THREE.DoubleSide} />
          </mesh>
          <mesh geometry={geo.line} position={[0, 0, s * 1.237]}>
            <meshStandardMaterial color="#C4A2D5" side={THREE.DoubleSide} />
          </mesh>
          <RoundedBox args={[0.24, 0.06, 0.04]} radius={0.015} position={[-1.42, 2.16, s * 1.25]} material={BLACK} />
          {[0.52, 0.8].map(y => (
            <RoundedBox key={y} args={[0.42, 0.05, 0.22]} radius={0.02} position={[-0.18, y, s * 1.16]} material={BLACK} />
          ))}
          <mesh material={BLACK} position={[-0.05, 3.42, s * 1.34]} rotation={[0, 0, 0.2]}>
            <boxGeometry args={[0.07, 0.05, 0.28]} />
          </mesh>
          <RoundedBox args={[0.13, 0.62, 0.24]} radius={0.05} position={[0.0, 3.06, s * 1.5]} material={BLACK} />
          <RoundedBox args={[0.02, 0.52, 0.19]} radius={0.01} position={[-0.075, 3.06, s * 1.5]} material={GLASS} />
          <mesh geometry={geo.fairing} material={WHITE} position={[0, 0, s * 1.18]} castShadow />
          <mesh geometry={geo.skirt} material={WHITE} position={[0, 0, s * 1.16]} castShadow />
          <mesh material={LILAC} position={[-3.0, 0.62, s * 1.2]}>
            <boxGeometry args={[1.95, 0.04, 0.012]} />
          </mesh>
          <mesh material={BLACK} position={[-4.8, 0.56, s * 0.98]}>
            <torusGeometry args={[0.66, 0.045, 10, 30, Math.PI]} />
          </mesh>
        </group>
      ))}
      <Wheel x={-1.15} z={1.05} spin={spin} />
      <Wheel x={-1.15} z={-1.05} spin={spin} />
      <Wheel x={-4.8} z={0.95} dual spin={spin} />
      <Wheel x={-4.8} z={-0.95} dual spin={spin} />
    </group>
  );
}

function Pallets({
  pallets,
  mode,
  hover,
  setHover,
  selected,
  onSelect,
}: {
  pallets: PalletVis[];
  mode: ColorMode;
  hover: number | null;
  setHover: (i: number | null) => void;
  selected?: string;
  onSelect?: (p: PalletVis) => void;
}) {
  const tex = useMemo(() => new Map(pallets.map(p => [p.productId, cartonTexture(p.color, p.color2)])), [pallets]);
  const shown = pallets.slice(0, FLOOR),
    depth = 13.2 / Math.max(15, Math.ceil(shown.length / 2));
  return (
    <group position={[-3.45, 1.42, 0]}>
      {shown.map((p, i) => {
        const row = Math.floor(i / 2),
          side = i % 2 ? -1 : 1;
        const h = 0.9 + Math.min(1, p.cartons / 110) * 0.85;
        const x = -depth / 2 - row * depth,
          z = side * 0.6;
        const picked = selected === p.id,
          on = hover === i || picked;
        const col = mode === 'expiry' ? expColor(p.daysLeft) : p.color;
        return (
          <group
            key={p.id}
            position={[x, picked ? 0.45 : 0, z]}
            onPointerOver={e => {
              e.stopPropagation();
              setHover(i);
            }}
            onPointerOut={() => setHover(null)}
            onClick={e => {
              e.stopPropagation();
              onSelect?.(p);
            }}
          >
            <mesh material={WOOD} position={[0, 0.07, 0]}>
              <boxGeometry args={[depth * 0.92, 0.14, 1.1]} />
            </mesh>
            <mesh position={[0, 0.14 + h / 2, 0]} castShadow>
              <boxGeometry args={[depth * 0.88, h, 1.06]} />
              <meshStandardMaterial
                map={mode === 'product' ? tex.get(p.productId) : undefined}
                color={mode === 'expiry' ? col : '#ffffff'}
                roughness={0.8}
                emissive={on ? '#6C3FC5' : '#000'}
                emissiveIntensity={on ? 0.55 : 0}
              />
            </mesh>
            <mesh position={[0, 0.14 + h + 0.004, 0]}>
              <boxGeometry args={[depth * 0.86, 0.01, 1.0]} />
              <meshBasicMaterial color={col} />
            </mesh>
            {/* A pallet that was picked tells about itself outside the picture */}
            {on && !(picked && onSelect) && (
              <Html position={[0, 0.3 + h, 0]} center zIndexRange={[20, 0]}>
                <div
                  className="pointer-events-none w-48 rounded-xl bg-ink/95 px-3 py-2 text-right text-white shadow-pop"
                  dir="rtl"
                >
                  <div className="text-xs font-semibold">{p.name}</div>
                  <div className="mt-0.5 text-[10px] text-white/70">
                    {p.lot && `الدفعة ${p.lot} · `}
                    {arCartons(p.cartons)}
                  </div>
                  <div className="mt-1 text-[10.5px]">
                    {p.daysLeft === undefined ? (
                      'تاريخ الصلاحية غير مكتوب'
                    ) : (
                      <>
                        ينتهي <b>{fmtDate(p.expiryDate)}</b>{' '}
                        <span style={{ color: expColor(p.daysLeft) }}>({daysText(p.daysLeft)})</span>
                      </>
                    )}
                  </div>
                </div>
              </Html>
            )}
          </group>
        );
      })}
    </group>
  );
}

function Trailer({
  xray,
  degrees,
  doorsOpen,
  pallets,
  mode,
  selected,
  onSelect,
}: {
  xray: boolean;
  degrees?: number;
  doorsOpen: boolean;
  pallets: PalletVis[];
  mode: ColorMode;
  selected?: string;
  onSelect?: (p: PalletVis) => void;
}) {
  const livery = useMemo(() => trailerLivery(degrees), [degrees]);
  const [hover, setHover] = useState<number | null>(null);
  const shell = useMemo(
    () =>
      new THREE.MeshPhysicalMaterial({ color: '#F7F6F2', roughness: 0.4, metalness: 0.05, clearcoat: 0.5, transparent: true }),
    [],
  );
  const doorL = useRef<THREE.Group>(null),
    doorR = useRef<THREE.Group>(null);
  useFrame((_, dt) => {
    shell.opacity = THREE.MathUtils.damp(shell.opacity, xray ? 0.12 : 1, 6, dt);
    shell.depthWrite = shell.opacity > 0.9;
    const target = doorsOpen ? 1.75 : 0;
    if (doorL.current) doorL.current.rotation.y = THREE.MathUtils.damp(doorL.current.rotation.y, -target, 4, dt);
    if (doorR.current) doorR.current.rotation.y = THREE.MathUtils.damp(doorR.current.rotation.y, target, 4, dt);
  });
  const L = 13.6,
    x0 = -3.25,
    cx = x0 - L / 2,
    xr = x0 - L;
  return (
    <group>
      {/* box shell */}
      <mesh material={shell} position={[cx, 2.72, 0]} castShadow>
        <boxGeometry args={[L, 2.75, 2.6]} />
      </mesh>
      <mesh material={DARK} position={[cx, 1.3, 0]}>
        <boxGeometry args={[L, 0.14, 2.56]} />
      </mesh>
      {/* livery panels */}
      <mesh position={[cx, 2.72, 1.302]} visible={!xray}>
        <planeGeometry args={[L - 0.2, 2.6]} />
        <meshStandardMaterial map={livery} emissiveMap={livery} emissive="#ffffff" emissiveIntensity={0.14} roughness={0.42} />
      </mesh>
      <mesh position={[cx, 2.72, -1.302]} rotation={[0, Math.PI, 0]} visible={!xray}>
        <planeGeometry args={[L - 0.2, 2.6]} />
        <meshStandardMaterial map={livery} emissiveMap={livery} emissive="#ffffff" emissiveIntensity={0.14} roughness={0.42} />
      </mesh>
      {/* top/bottom rails */}
      {[1, -1].map(s => (
        <group key={s}>
          <mesh material={CHROME} position={[cx, 4.1, s * 1.3]}>
            <boxGeometry args={[L, 0.05, 0.04]} />
          </mesh>
          <mesh material={CHROME} position={[cx, 1.36, s * 1.3]}>
            <boxGeometry args={[L, 0.06, 0.04]} />
          </mesh>
        </group>
      ))}
      {degrees !== undefined && (
        <>
          <RoundedBox args={[0.42, 1.45, 1.9]} radius={0.08} position={[x0 + 0.2, 3.15, 0]} material={WHITE} castShadow />
          <mesh material={DARK} position={[x0 + 0.42, 3.15, 0]}>
            <boxGeometry args={[0.02, 0.9, 1.5]} />
          </mesh>
          {Array.from({ length: 7 }).map((_, i) => (
            <mesh key={i} material={CHROME} position={[x0 + 0.44, 2.78 + i * 0.12, 0]}>
              <boxGeometry args={[0.01, 0.02, 1.4]} />
            </mesh>
          ))}
          <mesh position={[x0 + 0.44, 3.72, 0.55]}>
            <boxGeometry args={[0.01, 0.14, 0.34]} />
            <meshStandardMaterial color="#0F2A1C" emissive="#21D07A" emissiveIntensity={0.9} />
          </mesh>
        </>
      )}
      {/* side underride guards */}
      {[1, -1].map(s => (
        <mesh key={s} material={DARK} position={[x0 - 6.1, 0.86, s * 1.2]}>
          <boxGeometry args={[5.9, 0.5, 0.04]} />
        </mesh>
      ))}
      {/* posts and vertical seams */}
      {[1, -1].map(s =>
        [x0 - 0.04, xr + 0.04].map(x => (
          <mesh key={`${s}${x}`} material={CHROME} position={[x, 2.72, s * 1.305]}>
            <boxGeometry args={[0.08, 2.75, 0.02]} />
          </mesh>
        )),
      )}
      {[1, -1].map(s =>
        [0, 1, 2, 3, 4, 5].map(i => (
          <mesh key={`${s}-${i}`} material={AMBER} position={[x0 - 0.9 - i * 2.35, 1.28, s * 1.31]}>
            <boxGeometry args={[0.12, 0.05, 0.02]} />
          </mesh>
        )),
      )}
      <RoundedBox args={[1.3, 0.5, 0.5]} radius={0.05} position={[x0 - 4.0, 0.9, -0.85]} material={DARK} />
      {/* landing gear */}
      {[0.85, -0.85].map(z => (
        <mesh key={z} material={DARK} position={[x0 - 2.6, 0.75, z]}>
          <boxGeometry args={[0.14, 1.1, 0.14]} />
        </mesh>
      ))}
      {/* rear frame, lights, doors */}
      <mesh material={DARK} position={[xr - 0.02, 2.72, 0]}>
        <boxGeometry args={[0.06, 2.85, 2.66]} />
      </mesh>
      {[1, -1].map(s => (
        <group key={s}>
          <mesh material={TAIL} position={[xr - 0.06, 1.15, s * 1.0]}>
            <boxGeometry args={[0.04, 0.16, 0.38]} />
          </mesh>
          <mesh material={AMBER} position={[xr - 0.06, 1.15, s * 0.72]}>
            <boxGeometry args={[0.04, 0.16, 0.12]} />
          </mesh>
        </group>
      ))}
      <mesh material={DARK} position={[xr - 0.05, 0.98, 0]}>
        <boxGeometry args={[0.12, 0.18, 2.4]} />
      </mesh>
      <group ref={doorL} position={[xr - 0.07, 2.72, 1.28]}>
        <mesh material={shell} position={[0, 0, -0.64]}>
          <boxGeometry args={[0.06, 2.7, 1.28]} />
        </mesh>
        {[-0.3, -0.95].map(z => (
          <mesh key={z} material={CHROME} position={[-0.05, 0, z]}>
            <cylinderGeometry args={[0.025, 0.025, 2.6, 8]} />
          </mesh>
        ))}
      </group>
      <group ref={doorR} position={[xr - 0.07, 2.72, -1.28]}>
        <mesh material={shell} position={[0, 0, 0.64]}>
          <boxGeometry args={[0.06, 2.7, 1.28]} />
        </mesh>
        {[0.3, 0.95].map(z => (
          <mesh key={z} material={CHROME} position={[-0.05, 0, z]}>
            <cylinderGeometry args={[0.025, 0.025, 2.6, 8]} />
          </mesh>
        ))}
      </group>
      {/* mudflaps */}
      {[1, -1].map(s => (
        <mesh key={s} material={DARK} position={[xr + 0.6, 0.55, s * 1.05]}>
          <boxGeometry args={[0.03, 0.6, 0.5]} />
        </mesh>
      ))}
      {(xray || doorsOpen) && pallets.length > 0 && (
        <Pallets pallets={pallets} mode={mode} hover={hover} setHover={setHover} selected={selected} onSelect={onSelect} />
      )}
    </group>
  );
}

function TrailerWheels({ spin }: { spin: React.MutableRefObject<number> }) {
  return (
    <>
      {[-13.3, -14.65, -16.0].map(x => (
        <group key={x}>
          <Wheel x={x} z={0.98} dual spin={spin} />
          <Wheel x={x} z={-0.98} dual spin={spin} />
        </group>
      ))}
    </>
  );
}

type ViewKey = 'hero' | 'side' | 'rear' | 'top';
/** From where the camera looks, half the length to fit, and the point it looks at. The near wheels hang low in the rear view. */
const DIRS: Record<ViewKey, { d: V3; w: number; cx: number; cy: number }> = {
  hero: { d: [0.64, 0.16, -0.75], w: 7.5, cx: 0.75, cy: 1.75 },
  side: { d: [0.02, 0.1, -1], w: 9.3, cx: 0, cy: 1.75 },
  rear: { d: [-0.72, 0.3, -0.62], w: 8.1, cx: -1, cy: 1.35 },
  top: { d: [0.06, 0.95, -0.3], w: 9.3, cx: 0, cy: 1.75 },
};
type V3 = [number, number, number];
/** Places the camera so the whole truck fills the frame at any card size, then eases between views. */
function CameraRig({ view }: { view: ViewKey }) {
  const { camera, size } = useThree();
  const target = useMemo(() => {
    const { d, w, cx, cy } = DIRS[view],
      half = Math.tan((28 / 2) * (Math.PI / 180)),
      aspect = size.width / Math.max(1, size.height);
    const dist = Math.max(w / (half * aspect), 2.75 / half) + 4.6;
    return new THREE.Vector3(...d)
      .normalize()
      .multiplyScalar(dist)
      .add(new THREE.Vector3(cx, cy, 0));
  }, [view, size.width, size.height]);
  const t = useRef(0),
    first = useRef(true);
  useEffect(() => {
    t.current = 0;
    if (first.current) {
      camera.position.copy(target);
      camera.lookAt(DIRS[view].cx, DIRS[view].cy, 0);
      first.current = false;
      t.current = 9;
    }
  }, [target, camera]);
  useFrame((_, dt) => {
    if (t.current > 1.4) return;
    t.current += dt;
    camera.position.lerp(target, Math.min(1, dt * 3.6));
    camera.lookAt(DIRS[view].cx, DIRS[view].cy, 0);
  });
  return null;
}
/** Lane markings that slide under the truck while it is driving. */
function Road({ moving }: { moving?: boolean }) {
  const g = useRef<THREE.Group>(null);
  useFrame((_, dt) => {
    if (moving && g.current) {
      g.current.position.x -= dt * 7;
      if (g.current.position.x < -3) g.current.position.x += 3;
    }
  });
  return (
    <group ref={g}>
      {Array.from({ length: 11 }).map((_, i) => {
        const x = -15 + i * 3;
        return (
          <mesh key={i} position={[x, 0.005, -2.6]} rotation={[-Math.PI / 2, 0, 0]}>
            <planeGeometry args={[1.5, 0.09]} />
            <meshBasicMaterial color="#C4A2D5" transparent opacity={0.55 * (1 - Math.min(1, Math.abs(x) / 15))} />
          </mesh>
        );
      })}
    </group>
  );
}

function Scene({
  moving,
  xray,
  degrees,
  doorsOpen,
  pallets,
  mode,
  selected,
  onSelect,
  view,
  interactive,
}: Truck3DProps & { view: ViewKey }) {
  const spin = useRef(0);
  const group = useRef<THREE.Group>(null);
  useFrame((_, dt) => {
    if (moving) spin.current += dt * 4.5;
    if (group.current && moving) group.current.position.y = Math.sin(performance.now() / 180) * 0.008;
  });
  return (
    <>
      <ambientLight intensity={0.28} />
      <directionalLight position={[7, 13, -14]} intensity={2.5} castShadow shadow-mapSize={[1024, 1024]} />
      <directionalLight position={[-10, 6, 12]} intensity={0.45} />
      <Environment resolution={256}>
        <color attach="background" args={['#8A8590']} />
        <Lightformer intensity={3} position={[0, 9, -5]} scale={[26, 5, 1]} rotation={[Math.PI / 2.4, 0, 0]} />
        <Lightformer intensity={1.4} position={[-4, 3, -14]} scale={[26, 5, 1]} />
        <Lightformer intensity={2.4} position={[14, 9, 0]} scale={[14, 3, 1]} rotation={[0, -Math.PI / 2, 0]} color="#F6EEFF" />
        <Lightformer
          intensity={0.25}
          form="rect"
          position={[14, 1.5, 0]}
          scale={[20, 4, 1]}
          rotation={[0, -Math.PI / 2, 0]}
          color="#3F1337"
        />
        <Lightformer intensity={0.8} position={[0, -2, 0]} scale={[30, 30, 1]} rotation={[-Math.PI / 2, 0, 0]} color="#F3EEF4" />
      </Environment>
      <group ref={group} position={[8.3, 0, 0]}>
        <Tractor spin={spin} />
        <Trailer
          xray={!!xray}
          degrees={degrees}
          doorsOpen={!!doorsOpen}
          pallets={pallets ?? []}
          mode={mode ?? 'product'}
          selected={selected}
          onSelect={onSelect}
        />
        <TrailerWheels spin={spin} />
      </group>
      {moving && <Road moving />}
      <ContactShadows
        frames={moving ? 1 : 2}
        position={[0, 0, 0]}
        opacity={0.5}
        scale={34}
        blur={2.4}
        far={6}
        resolution={512}
        color="#2A0C25"
      />
      <CameraRig view={view} />
      {interactive && (
        <OrbitControls
          makeDefault
          enablePan={false}
          minDistance={11}
          maxDistance={44}
          minPolarAngle={0.35}
          maxPolarAngle={1.42}
          target={[DIRS[view].cx, DIRS[view].cy, 0]}
        />
      )}
    </>
  );
}

export interface Truck3DProps {
  moving?: boolean;
  xray?: boolean;
  /** What a reefer is kept at: draws its cooling unit and writes the degrees on its side. */
  degrees?: number;
  doorsOpen?: boolean;
  pallets?: PalletVis[];
  mode?: ColorMode;
  selected?: string;
  onSelect?: (p: PalletVis) => void;
  view?: 'hero' | 'side' | 'rear' | 'top';
  interactive?: boolean;
  height?: number;
}

export const hasWebGL = (() => {
  try {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') || c.getContext('webgl'));
  } catch {
    return false;
  }
})();

export default function Truck3D(props: Truck3DProps) {
  const { height = 260, view = 'hero' } = props;
  const box = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(true);
  useEffect(() => {
    if (!box.current) return;
    const io = new IntersectionObserver(e => setVisible(e[0].isIntersecting));
    io.observe(box.current);
    return () => io.disconnect();
  }, []);
  const calm = useMemo(() => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches, []);
  if (!hasWebGL)
    return (
      <div style={{ height }} className="flex items-center justify-center">
        <TruckSVG />
      </div>
    );
  return (
    <div ref={box} style={{ height }} className="relative">
      <Canvas
        shadows
        dpr={[1, 2]}
        frameloop={visible ? 'always' : 'never'}
        camera={{ position: [14, 5, -17], fov: 28 }}
        gl={{ antialias: true, alpha: true, preserveDrawingBuffer: true }}
        onCreated={({ gl }) => {
          gl.toneMapping = THREE.ACESFilmicToneMapping;
          gl.toneMappingExposure = 1.22;
        }}
      >
        <Suspense fallback={null}>
          <Scene {...props} moving={props.moving && !calm} view={view} />
        </Suspense>
      </Canvas>
    </div>
  );
}
