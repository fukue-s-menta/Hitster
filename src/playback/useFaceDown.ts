import { useCallback, useEffect, useRef, useState } from 'react';

export type FaceDownSupport = 'unsupported' | 'needs-permission' | 'ready' | 'denied';

/**
 * 端末を伏せたことを検知する（§6.2 の「伏せ検知方式」）。
 *
 * iOS 13+ は DeviceOrientationEvent.requestPermission() をユーザー操作の中から
 * 呼ばないと許可ダイアログが出ない。そのため enable() をボタンから呼ぶ設計にする。
 */
export function useFaceDown(onFaceDown: () => void) {
  const [support, setSupport] = useState<FaceDownSupport>('unsupported');
  const [armed, setArmed] = useState(false);
  const cbRef = useRef(onFaceDown);
  cbRef.current = onFaceDown;

  useEffect(() => {
    if (typeof window === 'undefined' || !('DeviceOrientationEvent' in window)) {
      setSupport('unsupported');
      return;
    }
    const ctor = window.DeviceOrientationEvent as unknown as {
      requestPermission?: () => Promise<PermissionState | 'granted' | 'denied'>;
    };
    setSupport(typeof ctor.requestPermission === 'function' ? 'needs-permission' : 'ready');
  }, []);

  const enable = useCallback(async () => {
    const ctor = window.DeviceOrientationEvent as unknown as {
      requestPermission?: () => Promise<string>;
    };
    if (typeof ctor?.requestPermission === 'function') {
      try {
        const res = await ctor.requestPermission();
        if (res !== 'granted') {
          setSupport('denied');
          return false;
        }
      } catch {
        setSupport('denied');
        return false;
      }
    }
    setSupport('ready');
    setArmed(true);
    return true;
  }, []);

  const disarm = useCallback(() => setArmed(false), []);

  useEffect(() => {
    if (!armed) return;
    let fired = false;
    const handler = (e: DeviceOrientationEvent) => {
      if (fired || e.beta == null) return;
      // 画面を上に向けているとき beta ≈ 0、伏せると |beta| ≈ 180 になる。
      if (Math.abs(e.beta) > 150) {
        fired = true;
        setArmed(false);
        cbRef.current();
      }
    };
    window.addEventListener('deviceorientation', handler);
    return () => window.removeEventListener('deviceorientation', handler);
  }, [armed]);

  return { support, armed, enable, disarm };
}
