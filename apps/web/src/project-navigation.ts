import { Injectable, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import type { ProjectMode } from '@easywiki/contracts';
import { WikiApi, apiError } from './api';

@Injectable({ providedIn: 'root' })
export class ProjectNavigation {
  private readonly api = inject(WikiApi);
  private readonly router = inject(Router);
  private readonly busy = signal(false);
  private readonly failure = signal('');
  readonly selecting = this.busy.asReadonly();
  readonly error = this.failure.asReadonly();

  async select(mode: ProjectMode) {
    if (this.busy()) return;
    this.busy.set(true);
    this.failure.set('');
    try {
      const project = await this.api.selectProject(mode);
      if (project) await this.router.navigate(['/wiki', project.id]);
    } catch (error) {
      this.failure.set(apiError(error).message);
    } finally {
      this.busy.set(false);
    }
  }
}
