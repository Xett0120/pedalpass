import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { forkJoin } from 'rxjs';
import { BikesService } from '../../core/bikes.service';
import { Bike, shownStatus } from '../../core/models';
import { SupabaseApi, errorMessage } from '../../core/supabase-api.service';

/** PedalPass at a glance. */
@Component({
  selector: 'app-dashboard',
  imports: [RouterLink],
  templateUrl: './dashboard.html',
  styles: `
    .model-row { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 6px 12px; padding: 8px 0; border-bottom: 1px solid var(--line); }
    .model-row:last-child { border-bottom: 0; }
    .model-row dd { margin: 0; }
    .model-ready { color: var(--green); }
    .track { height: 10px; border-radius: 999px; background: var(--surface-3); overflow: hidden; }
    .fill { height: 100%; border-radius: 999px; background: var(--blue); }
  `,
})
export class DashboardPage implements OnInit {
  private bikesApi = inject(BikesService);
  private api = inject(SupabaseApi);

  protected readonly bikes = signal<Bike[]>([]);
  protected readonly rides30 = signal(0);
  protected readonly ridesToday = signal(0);
  protected readonly usage = signal<{ id: string; rides: number }[]>([]);
  protected readonly loading = signal(true);
  protected readonly error = signal('');

  protected readonly ready = computed(() => this.bikes().filter((b) => shownStatus(b) === 'available').length);
  protected readonly models = computed(() => {
    const byModel = new Map<string, { label: string; ready: number; total: number }>();
    for (const bike of this.bikes()) {
      const model = bike.model?.trim() ?? '';
      const key = model.toLowerCase();
      const counts = byModel.get(key) ?? { label: model || 'Unspecified model', ready: 0, total: 0 };
      counts.total++;
      if (shownStatus(bike) === 'available') counts.ready++;
      byModel.set(key, counts);
    }
    return [...byModel].sort((left, right) => left[1].label.localeCompare(right[1].label));
  });

  ngOnInit() {
    this.load();
  }

  protected load() {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const monthAgo = new Date(today.getTime() - 29 * 86400000).toISOString();
    this.loading.set(true);
    this.error.set('');

    forkJoin({
      bikes: this.bikesApi.list(),
      rides: this.api.select<{ bike_id: string; started_at: string }>('rides', 'bike_id,started_at', { started_at: `gte.${monthAgo}` }),
    }).subscribe({
      next: ({ bikes, rides }) => {
        this.bikes.set(bikes);
        this.rides30.set(rides.length);
        this.ridesToday.set(rides.filter((r) => Date.parse(r.started_at) >= today.getTime()).length);
        const perBike = new Map<string, number>();
        for (const r of rides) perBike.set(r.bike_id, (perBike.get(r.bike_id) ?? 0) + 1);
        this.usage.set([...perBike].map(([id, n]) => ({ id, rides: n })).sort((a, b) => b.rides - a.rides).slice(0, 5));
        this.loading.set(false);
      },
      error: (e) => {
        this.error.set(errorMessage(e));
        this.loading.set(false);
      },
    });
  }

  protected barWidth(rides: number): number {
    return (rides / Math.max(1, ...this.usage().map((u) => u.rides))) * 100;
  }
}
