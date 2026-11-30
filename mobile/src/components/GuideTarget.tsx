import React, { ReactNode, useEffect, useRef } from 'react';
import { StyleProp, View, ViewStyle } from 'react-native';

export type MeasuredGuideTarget = { x: number; y: number; width: number; height: number; radius?: number };
type Measure = () => Promise<MeasuredGuideTarget | null>;

const targets = new Map<string, Measure>();

/**
 * Registers the exact on-screen bounds of a real feature for the guided tour.
 * `collapsable={false}` ensures Android keeps a native view that can be measured.
 */
export function GuideTarget({
  id,
  children,
  style,
  radius,
}: {
  id: string;
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  /** Visual corner radius of the feature, used by the adaptive tour spotlight. */
  radius?: number;
}) {
  const ref = useRef<any>(null);

  useEffect(() => {
    const measure: Measure = () =>
      new Promise((resolve) => {
        requestAnimationFrame(() => {
          ref.current?.measureInWindow((x: number, y: number, width: number, height: number) => {
            resolve(width > 0 && height > 0 ? { x, y, width, height, radius } : null);
          });
          if (!ref.current) resolve(null);
        });
      });
    targets.set(id, measure);
    return () => {
      if (targets.get(id) === measure) targets.delete(id);
    };
  }, [id, radius]);

  return <View ref={ref} collapsable={false} style={style}>{children}</View>;
}

export async function measureGuideTarget(id: string): Promise<MeasuredGuideTarget | null> {
  return targets.get(id)?.() ?? null;
}
