import { Component, inject, signal } from '@angular/core';
import { Router, RouterLink, RouterOutlet } from '@angular/router';
import { hostedMode } from './app-mode';
import { HostedApi } from './hosted-api';
import { IconComponent } from './icon';
import { ProjectNavigation } from './project-navigation';

type Theme = 'light' | 'dark';

function initialTheme(): Theme {
  try {
    const theme = localStorage.getItem('easywiki:theme');
    if (theme === 'light' || theme === 'dark') return theme;
  } catch {
    // The theme can still be set for this session.
  }
  return matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

@Component({
  selector: 'ew-app',
  imports: [RouterLink, RouterOutlet, IconComponent],
  template: `
    <a class="skip-link" href="#main-content" (click)="skip($event)">Skip to content</a>
    <header class="app-header">
      <div class="app-header-inner">
        <div class="header-links">
          <a class="brand" routerLink="/" aria-label="EasyWiki dashboard">
            <span class="brand-mark"><ew-icon name="book"/></span>
            <span class="brand-name">EasyWiki</span>
          </a>
          <a class="button markdown-guide-link" routerLink="/guide" target="_blank" rel="noopener"
            aria-label="Markdown Guide (opens in a new tab)" title="Markdown Guide (opens in a new tab)">
            <ew-icon name="file"/><span>Markdown Guide</span>
          </a>
        </div>
        <div class="header-actions">
          @if (hosted) {
            <span class="local-status"><span></span> Read-only</span>
            @if (github.authenticated()) {
              <button class="button" (click)="signOut()" [disabled]="signingOut()">Sign out</button>
            }
          } @else {
            <button class="button browse-project" (click)="projects.select('browse')" [disabled]="projects.selecting()">
              <ew-icon name="folder"/> Browse Project
            </button>
            <span class="local-status"><span></span> Local workspace</span>
          }
          <button class="button icon-button theme-toggle" (click)="toggle()" [attr.aria-label]="theme() === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'">
            <ew-icon [name]="theme() === 'dark' ? 'sun' : 'moon'"/>
          </button>
        </div>
      </div>
      @if (projects.selecting() || projects.error()) {
        <div class="project-feedback">
          @if (projects.selecting()) {
            <p class="notice" role="status">Waiting for the folder chooser…</p>
          } @else {
            <p class="notice error" role="alert">{{ projects.error() }}</p>
          }
        </div>
      }
    </header>
    <router-outlet/>
  `,
})
export class AppComponent {
  private readonly router = inject(Router);
  readonly hosted = hostedMode;
  readonly github = inject(HostedApi);
  readonly projects = inject(ProjectNavigation);
  readonly signingOut = signal(false);
  readonly theme = signal(initialTheme());

  constructor() {
    document.documentElement.dataset['theme'] = this.theme();
  }

  async signOut() {
    this.signingOut.set(true);
    try {
      await this.github.signOut();
    } catch {
      // Clearing the tab session still signs this browser out.
    } finally {
      await this.router.navigate(['/'], { replaceUrl: true });
      this.signingOut.set(false);
    }
  }

  skip(event: Event) {
    const main = document.getElementById('main-content');
    if (main) {
      event.preventDefault();
      main.focus();
    }
  }

  toggle() {
    const theme = this.theme() === 'dark' ? 'light' : 'dark';
    this.theme.set(theme);
    document.documentElement.dataset['theme'] = theme;
    try {
      localStorage.setItem('easywiki:theme', theme);
    } catch {
      // Keep the chosen theme for this session.
    }
  }
}
