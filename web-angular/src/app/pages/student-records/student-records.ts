import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { forkJoin } from 'rxjs';
import { Profile } from '../../core/models';
import { errorMessage, SupabaseApi } from '../../core/supabase-api.service';

type CampusUser = Pick<Profile, 'id' | 'name' | 'student_id' | 'member_type' | 'course' | 'department'>;
type Suspension = {
  id: number;
  rider_id: string | null;
  school_key: string;
  starts_on: string;
  ends_on: string;
  reason: string;
  cancelled_at: string | null;
  cancel_reason: string | null;
};

@Component({
  selector: 'app-student-records',
  imports: [FormsModule],
  templateUrl: './student-records.html',
})
export class StudentRecordsPage implements OnInit {
  private readonly api = inject(SupabaseApi);
  private readonly records = signal<CampusUser[]>([]);
  private readonly suspensions = signal<Suspension[]>([]);
  protected readonly memberType = signal<Profile['member_type'] | 'all'>('all');
  protected readonly department = signal('');
  protected readonly departments = computed(() => {
    const departments = new Map<string, string>();
    for (const user of this.records()) {
      const label = user.department?.trim();
      if (user.member_type === 'student' && label) {
        departments.set(label.toLowerCase(), label);
      }
    }
    return [...departments].sort((left, right) => left[1].localeCompare(right[1]));
  });
  protected readonly departmentFilter = computed(() => {
    const department = this.department();
    return this.memberType() === 'student' && this.departments().some(([key]) => key === department) ? department : '';
  });

  protected selectMemberType(memberType: Profile['member_type'] | 'all') {
    this.memberType.set(memberType);
    this.department.set('');
  }
  protected readonly query = signal('');
  protected readonly shown = computed(() => {
    const q = this.query().trim().toLowerCase();
    const department = this.departmentFilter();
    return this.records()
      .filter((user) => (this.memberType() === 'all' || user.member_type === this.memberType()) &&
        (!department || user.department?.trim().toLowerCase() === department) &&
        [user.name, user.student_id, user.course, user.department].some((value) => value?.toLowerCase().includes(q)))
      .map((student) => {
        const key = (student.student_id ?? '').toUpperCase().replace(/[^0-9A-Z]/g, '');
        const history = this.suspensions().filter((row) => row.rider_id === student.id || (key && row.school_key === key));
        return { ...student, history };
      });
  });
  protected readonly loading = signal(true);
  protected readonly error = signal('');
  protected readonly photo = signal<{ student: CampusUser; url?: string | null } | null>(null);

  ngOnInit() {
    this.load();
  }

  protected load() {
    this.loading.set(true);
    this.error.set('');
    forkJoin({
      users: this.api.select<CampusUser>('profiles', 'id,name,student_id,member_type,course,department', { role: 'eq.user' }, 'name'),
      history: this.api.select<Suspension>('rider_suspensions', 'id,rider_id,school_key,starts_on,ends_on,reason,cancelled_at,cancel_reason', {}, 'created_at.desc'),
    }).subscribe({
      next: ({ users, history }) => {
        this.records.set(users);
        this.suspensions.set(history);
        this.loading.set(false);
      },
      error: (error) => {
        this.error.set(errorMessage(error));
        this.loading.set(false);
      },
    });
  }

  protected viewPhoto(student: CampusUser) {
    const request = { student };
    this.photo.set(request);
    const setUrl = (url: string | null) => {
      if (this.photo() === request) this.photo.set({ student, url });
    };
    this.api.signedUrl('verification', student.id + '/id.jpg').subscribe({
      next: setUrl,
      error: () => setUrl(null),
    });
  }
}
