import { AfterViewInit, Component, ElementRef, OnDestroy, input, output, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Report } from '../../core/models';

/**
 * CHILD component — "Mark as fixed" (PARENT: ReportsPage). Maintenance has no account: they tell the
 * admin a bike is fixed, and the admin records it here. Sends { fixedBy, notes } up through `fixed`.
 */
@Component({
  selector: 'app-mark-fixed-dialog',
  imports: [FormsModule],
  template: `
    <dialog #panel class="report-sheet" aria-labelledby="report-title" (cancel)="cancel($event)">
      <div class="field">
        <button class="btn" type="button" (click)="cancelled.emit()" [disabled]="busy()">Back to reports</button>
        <div>
          <h2 id="report-title">{{ report().issue_title }}</h2>
          <p class="small muted"><span class="mono">{{ report().id }}</span> • {{ report().bike_id }}</p>
        </div>
        @if (report().status === 'Resolved') {
          <section class="card field">
            <h3>Resolution</h3>
            <p class="badge good">Fixed</p>
            @if (report().assigned_tech) { <p>Fixed by {{ report().assigned_tech }}</p> }
            @if (report().resolution_notes) { <p>{{ report().resolution_notes }}</p> }
          </section>
        } @else {
        <form class="card field" (ngSubmit)="submit()">
        <h3>Record the repair</h3>
        <div class="field">
          <label for="by">Fixed by</label>
          <input id="by" name="by" class="input" [(ngModel)]="fixedBy" placeholder="Name of the maintenance person" />
        </div>
        <div class="field">
          <label for="notes">What was fixed</label>
          <textarea id="notes" name="notes" class="input" [(ngModel)]="notes" placeholder="e.g. replaced the front brake pads"></textarea>
        </div>
        <label class="row small">
          <input type="checkbox" name="ok" [(ngModel)]="confirmed" />
          Maintenance confirmed {{ report().bike_id }} is fixed and safe to ride.
        </label>
        @if (error()) { <p class="error-text" role="alert">{{ error() }}</p> }
        <div class="row wrap">
          <button type="button" class="btn grow" (click)="cancelled.emit()" [disabled]="busy()">Cancel</button>
          <button type="submit" class="btn primary grow" [disabled]="!confirmed() || busy()">{{ busy() ? 'Saving…' : 'Mark as fixed' }}</button>
        </div>
        <p class="small muted">{{ report().bike_id }} becomes Available by itself unless it still has another open report.</p>
        </form>
        }
      </div>
    </dialog>
  `,
})
export class MarkFixedDialog implements AfterViewInit, OnDestroy {
  private panel = viewChild.required<ElementRef<HTMLDialogElement>>('panel');
  private overflow = '';

  ngAfterViewInit() {
    this.panel().nativeElement.showModal();
    this.overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
  }

  ngOnDestroy() {
    this.panel().nativeElement.close();
    document.body.style.overflow = this.overflow;
  }

  protected cancel(event: Event) {
    event.preventDefault();
    if (!this.busy()) this.cancelled.emit();
  }
  readonly report = input.required<Report>();
  readonly busy = input(false);
  readonly error = input('');
  readonly fixed = output<{ fixedBy: string; notes: string }>();
  readonly cancelled = output<void>();

  protected readonly fixedBy = signal('');
  protected readonly notes = signal('');
  protected readonly confirmed = signal(false);

  protected submit() {
    if (this.confirmed()) this.fixed.emit({ fixedBy: this.fixedBy(), notes: this.notes() });
  }
}
