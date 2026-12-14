import { provideHttpClient } from '@angular/common/http';
import { bootstrapApplication } from '@angular/platform-browser';
import { inject } from '@angular/core';
import { provideRouter, Router, withHashLocation } from '@angular/router';
import type { CanActivateFn, CanDeactivateFn, Routes } from '@angular/router';
import { AppComponent } from './app';
import { hostedMode } from './app-mode';
import { HostedApi } from './hosted-api';
import type { WikiComponent } from './wiki';

const leaveWiki: CanDeactivateFn<WikiComponent> = wiki => wiki.canLeave();
const loadWiki = () => import('./wiki').then(module => module.WikiComponent);
const loadDashboard = () => import('./dashboard').then(module => module.DashboardComponent);
const signIn: CanActivateFn = (_route, state) => inject(HostedApi).authenticated() ||
  inject(Router).createUrlTree(['/'], { queryParams: { returnTo: state.url } });
const routes: Routes = hostedMode ? [
  { path: '', loadComponent: () => import('./repositories').then(module => module.RepositoriesComponent), title: 'EasyWiki' },
  { path: 'repo/:repoId', loadComponent: loadDashboard, canActivate: [signIn], title: 'Wikis · EasyWiki' },
  { path: 'repo/:repoId/wiki/:wikiId/:pageId', loadComponent: loadWiki, canActivate: [signIn], title: 'Read wiki · EasyWiki' },
  { path: 'repo/:repoId/wiki/:wikiId', loadComponent: loadWiki, canActivate: [signIn], title: 'Wiki · EasyWiki' },
] : [
  { path: '', loadComponent: loadDashboard, title: 'EasyWiki' },
  { path: 'wiki/:wikiId/:pageId', loadComponent: loadWiki, canDeactivate: [leaveWiki], title: 'Read wiki · EasyWiki' },
  { path: 'wiki/:wikiId', loadComponent: loadWiki, canDeactivate: [leaveWiki], title: 'Wiki · EasyWiki' },
];
routes.push(
  { path: 'guide', redirectTo: 'guide/how-to-use-easywiki', pathMatch: 'full' },
  { path: 'guide/:pageId', loadComponent: () => import('./guide').then(module => module.GuideComponent), title: 'Markdown Guide · EasyWiki' },
  { path: '**', redirectTo: '' },
);

void bootstrapApplication(AppComponent, {
  providers: [provideHttpClient(), hostedMode ? provideRouter(routes, withHashLocation()) : provideRouter(routes)],
});
