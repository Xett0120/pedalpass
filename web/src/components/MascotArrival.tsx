import { useEffect, useRef, useState } from 'react';
import './MascotArrival.css';

export function MascotArrival({ className, alt }: { className: string; alt: string }) {
  const stage = useRef<HTMLDivElement>(null);
  const image = useRef<HTMLImageElement>(null);
  const [visible, setVisible] = useState(false);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    const rider = image.current;
    if (rider?.complete && rider.naturalWidth > 0) setLoaded(true);

    const target = stage.current;
    if (!target) return;
    const bounds = target.getBoundingClientRect();
    const inViewport = bounds.width > 0 && bounds.height > 0 &&
      bounds.bottom > 0 && bounds.top < window.innerHeight &&
      bounds.right > 0 && bounds.left < window.innerWidth;
    if (inViewport || typeof IntersectionObserver === 'undefined') {
      setVisible(true);
      return;
    }

    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting || entry.intersectionRatio === 0) return;
      setVisible(true);
      observer.disconnect();
    }, { threshold: 0.01 });
    observer.observe(target);
    return () => observer.disconnect();
  }, []);

  return (
    <div ref={stage} className={`mascot-arrival ${className}${visible && loaded ? ' mascot-arrival--playing' : ''}`}>
      <div className="mascot-arrival__road" aria-hidden="true" />
      <div className="mascot-arrival__rider">
        <img ref={image} src="/images/pedalpass-uniform-mascot.png" alt={alt}
          width="1254" height="1254" onLoad={() => setLoaded(true)} />
      </div>
    </div>
  );
}
