import { Component, computed, input } from '@angular/core';
import { Bike, STATUS_LABEL, shownStatus } from '../core/models';

/** A bike's operational status as a coloured pill. */
@Component({
  selector: 'app-status-badge',
  template: `<span class="badge" [class]="status()">{{ label() }}</span>`,
  host: { style: 'display: contents' },
})
export class StatusBadge {
  readonly bike = input.required<Pick<Bike, 'status'>>();

  protected readonly status = computed(() => shownStatus(this.bike()));
  protected readonly label = computed(() => STATUS_LABEL[this.status()]);
}
