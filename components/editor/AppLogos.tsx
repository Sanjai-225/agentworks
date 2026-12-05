'use client';

import React, { useEffect, useState } from 'react';

export interface AppBrandInfo {
  name: string;
  color: string;
  bgTint: string;
}

export const APP_BRAND_META: Record<string, AppBrandInfo> = {
  gmail: { name: 'Gmail', color: '#EA4335', bgTint: 'rgba(234, 67, 53, 0.10)' },
  slack: { name: 'Slack', color: '#4A154B', bgTint: 'rgba(74, 21, 75, 0.10)' },
  github: { name: 'GitHub', color: '#1F2328', bgTint: 'rgba(31, 35, 40, 0.08)' },
  notion: { name: 'Notion', color: '#111827', bgTint: 'rgba(17, 24, 39, 0.08)' },
  googlecalendar: { name: 'Google Calendar', color: '#4285F4', bgTint: 'rgba(66, 133, 244, 0.10)' },
  googlesheets: { name: 'Google Sheets', color: '#0F9D58', bgTint: 'rgba(15, 157, 88, 0.10)' },
  googledocs: { name: 'Google Docs', color: '#4285F4', bgTint: 'rgba(66, 133, 244, 0.10)' },
  googlemeet: { name: 'Google Meet', color: '#00897B', bgTint: 'rgba(0, 137, 123, 0.10)' },
  googledrive: { name: 'Google Drive', color: '#34A853', bgTint: 'rgba(52, 168, 83, 0.10)' },
  linear: { name: 'Linear', color: '#5E6AD2', bgTint: 'rgba(94, 106, 210, 0.10)' },
  jira: { name: 'Jira', color: '#0052CC', bgTint: 'rgba(0, 82, 204, 0.10)' },
  confluence: { name: 'Confluence', color: '#172B4D', bgTint: 'rgba(0, 82, 204, 0.10)' },
  hubspot: { name: 'HubSpot', color: '#FF7A59', bgTint: 'rgba(255, 122, 89, 0.12)' },
  salesforce: { name: 'Salesforce', color: '#00A1E0', bgTint: 'rgba(0, 161, 224, 0.10)' },
  stripe: { name: 'Stripe', color: '#635BFF', bgTint: 'rgba(99, 91, 255, 0.10)' },
  zendesk: { name: 'Zendesk', color: '#03363D', bgTint: 'rgba(3, 54, 61, 0.10)' },
  discord: { name: 'Discord', color: '#5865F2', bgTint: 'rgba(88, 101, 242, 0.10)' },
  airtable: { name: 'Airtable', color: '#18BFFF', bgTint: 'rgba(24, 191, 255, 0.10)' },
  shopify: { name: 'Shopify', color: '#95BF47', bgTint: 'rgba(149, 191, 71, 0.12)' },
  trello: { name: 'Trello', color: '#0079BF', bgTint: 'rgba(0, 121, 191, 0.10)' },
  asana: { name: 'Asana', color: '#F06A6A', bgTint: 'rgba(240, 106, 106, 0.12)' },
  clickup: { name: 'ClickUp', color: '#7B68EE', bgTint: 'rgba(123, 104, 238, 0.12)' },
  dropbox: { name: 'Dropbox', color: '#0061FF', bgTint: 'rgba(0, 97, 255, 0.10)' },
  figma: { name: 'Figma', color: '#F24E1E', bgTint: 'rgba(242, 78, 30, 0.10)' },
  zoom: { name: 'Zoom', color: '#2D8CFF', bgTint: 'rgba(45, 140, 255, 0.10)' },
  whatsapp: { name: 'WhatsApp', color: '#25D366', bgTint: 'rgba(37, 211, 102, 0.10)' },
  telegram: { name: 'Telegram', color: '#26A5E4', bgTint: 'rgba(38, 165, 228, 0.10)' },
  twitter: { name: 'X', color: '#111827', bgTint: 'rgba(17, 24, 39, 0.08)' },
  x: { name: 'X', color: '#111827', bgTint: 'rgba(17, 24, 39, 0.08)' },
  linkedin: { name: 'LinkedIn', color: '#0A66C2', bgTint: 'rgba(10, 102, 194, 0.10)' },
  youtube: { name: 'YouTube', color: '#FF0000', bgTint: 'rgba(255, 0, 0, 0.10)' },
  gitlab: { name: 'GitLab', color: '#FC6D26', bgTint: 'rgba(252, 109, 38, 0.10)' },
  supabase: { name: 'Supabase', color: '#3ECF8E', bgTint: 'rgba(62, 207, 142, 0.10)' },
  outlook: { name: 'Outlook', color: '#0078D4', bgTint: 'rgba(0, 120, 212, 0.10)' },
  microsoftteams: { name: 'Microsoft Teams', color: '#6264A7', bgTint: 'rgba(98, 100, 167, 0.12)' },
  intercom: { name: 'Intercom', color: '#1F8DED', bgTint: 'rgba(31, 141, 237, 0.10)' },
  mailchimp: { name: 'Mailchimp', color: '#FFE01B', bgTint: 'rgba(255, 224, 27, 0.16)' },
  calendly: { name: 'Calendly', color: '#006BFF', bgTint: 'rgba(0, 107, 255, 0.10)' },
  twilio: { name: 'Twilio', color: '#F22F46', bgTint: 'rgba(242, 47, 70, 0.10)' },
  pipedrive: { name: 'Pipedrive', color: '#1A1F36', bgTint: 'rgba(26, 31, 54, 0.10)' },
  reddit: { name: 'Reddit', color: '#FF4500', bgTint: 'rgba(255, 69, 0, 0.10)' },
};

const FALLBACK_PALETTE = [
  { color: '#4F46E5', bg: 'rgba(79, 70, 229, 0.12)' },
  { color: '#0EA5E9', bg: 'rgba(14, 165, 233, 0.12)' },
  { color: '#10B981', bg: 'rgba(16, 185, 129, 0.12)' },
  { color: '#F59E0B', bg: 'rgba(245, 158, 11, 0.14)' },
  { color: '#EC4899', bg: 'rgba(236, 72, 153, 0.12)' },
  { color: '#8B5CF6', bg: 'rgba(139, 92, 246, 0.12)' },
  { color: '#14B8A6', bg: 'rgba(20, 184, 166, 0.12)' },
  { color: '#F97316', bg: 'rgba(249, 115, 22, 0.12)' },
];

function paletteForSlug(slug: string): { color: string; bg: string } {
  let hash = 0;
  for (let i = 0; i < slug.length; i += 1) {
    hash = (hash * 31 + slug.charCodeAt(i)) | 0;
  }
  return FALLBACK_PALETTE[Math.abs(hash) % FALLBACK_PALETTE.length];
}

/** Infer a normalized Composio toolkit slug from either a toolkit slug or an action slug (e.g. HUBSPOT_CREATE_CONTACT -> hubspot). */
export function inferToolkitSlug(slugOrAction?: string | null): string {
  const raw = String(slugOrAction || '').trim().toLowerCase();
  if (!raw) return '';
  if (APP_BRAND_META[raw]) return raw;
  const compact = raw.replace(/[-_\s]/g, '');
  if (APP_BRAND_META[compact]) return compact;
  const prefix = raw.split('_')[0];
  if (APP_BRAND_META[prefix]) return prefix;
  if (raw.startsWith('google_calendar') || raw.startsWith('googlecalendar')) return 'googlecalendar';
  if (raw.startsWith('google_sheets') || raw.startsWith('googlesheets')) return 'googlesheets';
  if (raw.startsWith('google_drive') || raw.startsWith('googledrive')) return 'googledrive';
  if (raw.startsWith('google_docs') || raw.startsWith('googledocs')) return 'googledocs';
  if (raw.startsWith('google_meet') || raw.startsWith('googlemeet')) return 'googlemeet';
  if (raw.startsWith('microsoft_teams') || raw.startsWith('msteams')) return 'microsoftteams';
  return prefix || raw;
}

export function formatToolkitLabel(slugOrAction?: string | null): string {
  const slug = inferToolkitSlug(slugOrAction);
  if (APP_BRAND_META[slug]) return APP_BRAND_META[slug].name;
  return slug ? slug.charAt(0).toUpperCase() + slug.slice(1) : 'App';
}

function renderBrandSvg(slug: string, size: number): React.ReactNode {
  switch (slug) {
    case 'gmail':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M2 6.5V18a2 2 0 0 0 2 2h2.2V11.3L12 15.6l5.8-4.3V20H20a2 2 0 0 0 2-2V6.5L12 13.8 2 6.5Z" fill="#EA4335" />
          <path d="M2 6.5V18a2 2 0 0 0 2 2h2.2V11.3L2 8.2V6.5Z" fill="#4285F4" />
          <path d="M22 6.5V18a2 2 0 0 1-2 2h-2.2V11.3L22 8.2V6.5Z" fill="#34A853" />
          <path d="M17.8 11.3V5.4l2.1-1.5A1.5 1.5 0 0 1 22 5.1v3.1l-4.2 3.1Z" fill="#FBBC05" />
          <path d="M6.2 11.3V5.4L4.1 3.9A1.5 1.5 0 0 0 2 5.1v3.1l4.2 3.1Z" fill="#C5221F" />
          <path d="M6.2 5.4 12 9.7l5.8-4.3v5.9L12 15.6 6.2 11.3V5.4Z" fill="#EA4335" />
        </svg>
      );

    case 'slack':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M5.5 15a2 2 0 1 1-2-2h2v2Zm1 0a2 2 0 1 1 4 0v5a2 2 0 1 1-4 0v-5Z" fill="#E01E5A" />
          <path d="M9 5.5a2 2 0 1 1 2-2v2H9Zm0 1a2 2 0 1 1 0 4H4a2 2 0 1 1 0-4h5Z" fill="#36C5F0" />
          <path d="M18.5 9a2 2 0 1 1 2 2h-2V9Zm-1 0a2 2 0 1 1-4 0V4a2 2 0 1 1 4 0v5Z" fill="#2EB67D" />
          <path d="M15 18.5a2 2 0 1 1-2 2v-2h2Zm0-1a2 2 0 1 1 0-4h5a2 2 0 1 1 0 4h-5Z" fill="#ECB22E" />
        </svg>
      );

    case 'github':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path
            fillRule="evenodd"
            clipRule="evenodd"
            d="M12 2C6.475 2 2 6.588 2 12.253c0 4.53 2.862 8.37 6.837 9.727.5.092.688-.219.688-.489 0-.243-.013-1.05-.013-1.904-2.512.467-3.162-.627-3.362-1.202-.113-.295-.6-1.202-1.025-1.445-.35-.192-.85-.665-.013-.678.788-.012 1.35.742 1.538 1.05.9 1.547 2.337 1.112 2.912.844.088-.665.35-1.112.638-1.368-2.225-.256-4.55-1.138-4.55-5.056 0-1.113.387-2.034 1.025-2.75-.1-.256-.45-1.304.1-2.712 0 0 .837-.269 2.75 1.049a9.35 9.35 0 0 1 2.5-.345c.85 0 1.7.115 2.5.345 1.912-1.33 2.75-1.049 2.75-1.049.55 1.408.2 2.456.1 2.712.637.716 1.025 1.624 1.025 2.75 0 3.93-2.338 4.8-4.563 5.056.363.32.675.934.675 1.893 0 1.368-.012 2.469-.012 2.814 0 .269.187.588.687.486A10.22 10.22 0 0 0 22 12.253C22 6.588 17.525 2 12 2Z"
            fill="#181717"
          />
        </svg>
      );

    case 'notion':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path
            d="M4.5 4.2 15.8 3.3c1-.08 1.3.04 2 .56l2.4 1.72c.38.28.5.46.5.84v13.2c0 .84-.3 1.34-1.34 1.42l-12.7.76c-.76.04-1.16-.1-1.58-.64L3.1 18.6c-.4-.54-.56-.96-.56-1.56V5.5c0-.78.34-1.22 1.96-1.3Z"
            fill="#FFFFFF"
            stroke="#111827"
            strokeWidth="1.5"
            strokeLinejoin="round"
          />
          <path d="M8.4 8.7v8.4h1.7v-5.6l4.3 5.6h1.7V8.7h-1.7v5.3L10.2 8.7H8.4Z" fill="#111827" />
        </svg>
      );

    case 'googlecalendar':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <rect x="3" y="3" width="18" height="18" rx="3" fill="#FFFFFF" />
          <path d="M3 6a3 3 0 0 1 3-3h12v4.5H3V6Z" fill="#4285F4" />
          <path d="M18 3h0a3 3 0 0 1 3 3v12h-4.5V7.5L18 3Z" fill="#1967D2" />
          <path d="M16.5 16.5H21v1.5a3 3 0 0 1-3 3h-1.5v-4.5Z" fill="#EA4335" />
          <path d="M7.5 16.5h9V21h-9v-4.5Z" fill="#34A853" />
          <path d="M3 16.5h4.5V21H6a3 3 0 0 1-3-3v-1.5Z" fill="#FBBC05" />
          <path d="M3 7.5h4.5v9H3v-9Z" fill="#4285F4" />
          <rect x="6.8" y="6.8" width="10.4" height="10.4" rx="1" fill="#FFFFFF" />
          <text x="12" y="14.7" textAnchor="middle" fontSize="7.4" fontWeight="700" fontFamily="system-ui, -apple-system, sans-serif" fill="#1967D2">
            31
          </text>
        </svg>
      );

    case 'googlesheets':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M6 2h8.2L20 7.8V20a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2Z" fill="#0F9D58" />
          <path d="M14.2 2v4a1.8 1.8 0 0 0 1.8 1.8h4L14.2 2Z" fill="#87CEAC" />
          <rect x="7" y="11" width="10" height="7" rx="0.8" stroke="#FFFFFF" strokeWidth="1.4" />
          <line x1="7" y1="14.5" x2="17" y2="14.5" stroke="#FFFFFF" strokeWidth="1.3" />
          <line x1="11.2" y1="11" x2="11.2" y2="18" stroke="#FFFFFF" strokeWidth="1.3" />
        </svg>
      );

    case 'googledocs':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M6 2h8.2L20 7.8V20a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2Z" fill="#4285F4" />
          <path d="M14.2 2v4a1.8 1.8 0 0 0 1.8 1.8h4L14.2 2Z" fill="#A1C2FA" />
          <line x1="7.5" y1="12" x2="16.5" y2="12" stroke="#FFFFFF" strokeWidth="1.5" strokeLinecap="round" />
          <line x1="7.5" y1="15" x2="16.5" y2="15" stroke="#FFFFFF" strokeWidth="1.5" strokeLinecap="round" />
          <line x1="7.5" y1="18" x2="13.2" y2="18" stroke="#FFFFFF" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
      );

    case 'googlemeet':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <rect x="2.5" y="6" width="13.5" height="12" rx="2.5" fill="#00897B" />
          <path d="M16 10.2 21.5 6.8v10.4L16 13.8v-3.6Z" fill="#34A853" />
          <rect x="2.5" y="6" width="5" height="5" rx="1.5" fill="#4285F4" />
          <rect x="2.5" y="13" width="5" height="5" rx="1.5" fill="#EA4335" />
        </svg>
      );

    case 'linear':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <circle cx="12" cy="12" r="9.5" fill="#5E6AD2" />
          <path d="M4.2 14.3 9.7 19.8A9.5 9.5 0 0 1 4.2 14.3Z" fill="#FFFFFF" opacity="0.95" />
          <path d="M3.2 11.4 12.6 20.8a9.5 9.5 0 0 1-1.9.4L2.8 13.3c.1-.7.2-1.3.4-1.9Z" fill="#FFFFFF" opacity="0.95" />
          <path d="M4.5 7.9 16.1 19.5c-.5.4-1.1.7-1.6 1L3.5 9.5c.3-.6.6-1.1 1-1.6Z" fill="#FFFFFF" opacity="0.95" />
        </svg>
      );

    case 'jira':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M20.6 3H11.4a4.2 4.2 0 0 0 4.2 4.2h1.7v1.7a4.2 4.2 0 0 0 4.2 4.2V3.9a.9.9 0 0 0-.9-.9Z" fill="#2684FF" />
          <path d="M16 7.6H6.8A4.2 4.2 0 0 0 11 11.8h1.7v1.7a4.2 4.2 0 0 0 4.2 4.2V8.5a.9.9 0 0 0-.9-.9Z" fill="#0052CC" />
          <path d="M11.4 12.2H2.2a4.2 4.2 0 0 0 4.2 4.2h1.7v1.7a4.2 4.2 0 0 0 4.2 4.2v-9.2a.9.9 0 0 0-.9-.9Z" fill="#2684FF" />
        </svg>
      );

    case 'hubspot':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <circle cx="15.2" cy="13.2" r="3.6" stroke="#FF7A59" strokeWidth="2.3" />
          <line x1="15.2" y1="6.4" x2="15.2" y2="9.6" stroke="#FF7A59" strokeWidth="2.1" strokeLinecap="round" />
          <circle cx="15.2" cy="4.8" r="1.8" fill="#FF7A59" />
          <line x1="12.1" y1="15.1" x2="8.4" y2="17.8" stroke="#FF7A59" strokeWidth="2.1" strokeLinecap="round" />
          <circle cx="6.8" cy="18.8" r="2.2" fill="#FF7A59" />
          <line x1="12.2" y1="11.2" x2="8.7" y2="8.7" stroke="#FF7A59" strokeWidth="2.1" strokeLinecap="round" />
          <circle cx="7.3" cy="7.7" r="1.6" fill="#FF7A59" />
        </svg>
      );

    case 'salesforce':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path
            d="M9.6 6.2a4.5 4.5 0 0 1 7.6 1.2A3.6 3.6 0 0 1 21.8 11c0 2-1.6 3.6-3.6 3.6h-.3a3.3 3.3 0 0 1-5.8 1.5 3.6 3.6 0 0 1-5.7-.9A3.5 3.5 0 0 1 2.2 12c0-1.9 1.5-3.4 3.4-3.5a4.2 4.2 0 0 1 4-2.3Z"
            fill="#00A1E0"
          />
          <text x="12" y="13.6" textAnchor="middle" fontSize="4.6" fontWeight="700" fontStyle="italic" fontFamily="system-ui, -apple-system, sans-serif" fill="#FFFFFF">
            SF
          </text>
        </svg>
      );

    case 'stripe':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <rect x="2.5" y="2.5" width="19" height="19" rx="4.5" fill="#635BFF" />
          <path
            d="M11.3 9.7c0-.7.6-1 1.5-1 1.3 0 2.9.4 4.1 1.1V6.3a10.4 10.4 0 0 0-4.1-.8c-3.3 0-5.5 1.7-5.5 4.6 0 4.5 6.1 3.8 6.1 5.7 0 .8-.7 1.1-1.7 1.1-1.5 0-3.3-.6-4.7-1.4v3.6c1.6.7 3.2 1 4.7 1 3.4 0 5.7-1.7 5.7-4.6 0-4.8-6.1-4-6.1-5.8Z"
            fill="#FFFFFF"
          />
        </svg>
      );

    case 'zendesk':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M11 9.5 4 18h7V9.5Z" fill="#03363D" />
          <path d="M11 6a3.5 3.5 0 0 1-7 0h7Z" fill="#03363D" />
          <path d="M13 14.5 20 6h-7v8.5Z" fill="#03363D" />
          <path d="M13 18a3.5 3.5 0 0 1 7 0h-7Z" fill="#03363D" />
        </svg>
      );

    case 'discord':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path
            d="M19.3 5.4a16.8 16.8 0 0 0-4.2-1.3c-.2.3-.4.8-.5 1.1a15.5 15.5 0 0 0-5.2 0c-.1-.3-.3-.8-.5-1.1a16.7 16.7 0 0 0-4.2 1.3C2.1 9.3 1.4 13.1 1.7 16.8a17 17 0 0 0 5.1 2.6c.4-.6.8-1.2 1.1-1.8-.6-.2-1.2-.5-1.7-.8.1-.1.3-.2.4-.3 3.3 1.5 6.9 1.5 10.2 0 .1.1.3.2.4.3-.6.3-1.1.6-1.7.8.3.6.7 1.2 1.1 1.8a16.9 16.9 0 0 0 5.1-2.6c.4-4.3-.7-8.1-2.4-11.4ZM8.7 14.5c-1 0-1.8-.9-1.8-2s.8-2 1.8-2 1.8.9 1.8 2-.8 2-1.8 2Zm6.6 0c-1 0-1.8-.9-1.8-2s.8-2 1.8-2 1.8.9 1.8 2-.8 2-1.8 2Z"
            fill="#5865F2"
          />
        </svg>
      );

    case 'airtable':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M11.3 3.6 3.5 6.8c-.4.2-.4.7 0 .9l7.8 3.2c.4.2 1 .2 1.4 0l7.8-3.2c.4-.2.4-.7 0-.9l-7.8-3.2c-.4-.2-1-.2-1.4 0Z" fill="#FCB400" />
          <path d="M12.7 12.6v7.5c0 .5.5.8 1 .6l7.3-3.1c.3-.1.5-.4.5-.8v-7.2c0-.5-.5-.8-1-.6l-7.3 3c-.3.1-.5.4-.5.6Z" fill="#18BFFF" />
          <path d="M11.2 12.6 3.6 9.4c-.5-.2-1 .1-1 .6v7c0 .4.2.7.6.8l7.3 3c.5.2 1-.1 1-.6v-7c0-.3-.1-.5-.3-.6Z" fill="#F82B60" />
        </svg>
      );

    case 'googledrive':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M8.6 3.5h6.8l6.2 10.7-3.4 5.8H5.8L2.4 14.2 8.6 3.5Z" fill="#FFFFFF" />
          <path d="M8.6 3.5 2.4 14.2l3.4 5.8 6.2-10.7L8.6 3.5Z" fill="#0F9D58" />
          <path d="M15.4 3.5H8.6l6.2 10.7h6.8L15.4 3.5Z" fill="#FBBC05" />
          <path d="M5.8 20h12.4l3.4-5.8H9.2L5.8 20Z" fill="#4285F4" />
        </svg>
      );

    case 'shopify':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M18.3 6.2c-.1-.1-.2-.1-.3-.1h-1.6c-.2-1.6-1.4-3.1-3.1-3.1h-.3c-.5-.6-1.1-.9-1.7-.9-2.2 0-3.3 2.8-3.6 4H6c-.2 0-.3.1-.4.3L3.8 19.6c0 .2.1.4.3.4h14.7c.2 0 .4-.2.3-.4l-.8-13.4Z" fill="#95BF47" />
          <path d="M12.7 10.6c-.4-.2-.9-.3-1.4-.3-1.1 0-1.9.7-1.9 1.7 0 .9.5 1.4 1.5 1.8.8.3 1.1.5 1.1 1 0 .5-.4.8-1 .8-.6 0-1.3-.2-1.8-.6l-.4 1.2c.5.3 1.3.6 2.1.6 1.5 0 2.4-.8 2.4-2 0-1-.5-1.5-1.6-1.9-.7-.3-1-.5-1-.9 0-.4.3-.6.8-.6.4 0 .9.1 1.3.3l.4-1.1Z" fill="#FFFFFF" />
        </svg>
      );

    case 'trello':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <rect x="2.5" y="2.5" width="19" height="19" rx="3.5" fill="#0079BF" />
          <rect x="5.5" y="5.5" width="5.2" height="12.2" rx="1.2" fill="#FFFFFF" />
          <rect x="13.3" y="5.5" width="5.2" height="7.6" rx="1.2" fill="#FFFFFF" />
        </svg>
      );

    case 'asana':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <circle cx="12" cy="7.3" r="3.6" fill="#F06A6A" />
          <circle cx="6.8" cy="16.2" r="3.6" fill="#F06A6A" />
          <circle cx="17.2" cy="16.2" r="3.6" fill="#F06A6A" />
        </svg>
      );

    case 'dropbox':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M7.3 3.5 2 7l5.3 3.5L12 7 7.3 3.5ZM16.7 3.5 12 7l4.7 3.5L22 7l-5.3-3.5ZM2 14l5.3 3.5L12 14l-4.7-3.5L2 14ZM16.7 10.5 12 14l4.7 3.5L22 14l-5.3-3.5ZM7.3 18.8 12 22l4.7-3.2L12 15.6l-4.7 3.2Z" fill="#0061FF" />
        </svg>
      );

    case 'figma':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M8.5 3h3.5v6H8.5a3 3 0 0 1 0-6Z" fill="#F24E1E" />
          <path d="M12 3h3.5a3 3 0 0 1 0 6H12V3Z" fill="#FF7262" />
          <path d="M12 9h3.5a3 3 0 0 1 0 6H12V9Z" fill="#1ABCFE" />
          <path d="M8.5 9H12v6H8.5a3 3 0 0 1 0-6Z" fill="#A259FF" />
          <path d="M8.5 15H12v3a3 3 0 1 1-3.5-3Z" fill="#0ACF83" />
        </svg>
      );

    case 'twitter':
    case 'x':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M17.8 3.5h2.9l-6.4 7.3 7.5 9.7h-5.9l-4.6-6-5.2 6H3.2l6.8-7.8L2.8 3.5h6l4.2 5.5 4.8-5.5Zm-1 15.2h1.6L7.9 5.2H6.2l10.6 13.5Z" fill="#111827" />
        </svg>
      );

    case 'linkedin':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <rect x="2.5" y="2.5" width="19" height="19" rx="3.2" fill="#0A66C2" />
          <circle cx="7.4" cy="7.6" r="1.4" fill="#FFFFFF" />
          <rect x="6.2" y="10.2" width="2.4" height="7.6" rx="0.4" fill="#FFFFFF" />
          <path d="M11 10.2h2.3v1.1c.4-.7 1.3-1.3 2.5-1.3 2.1 0 3 1.3 3 3.4v4.4h-2.4v-3.9c0-1-.4-1.7-1.4-1.7-1 0-1.6.7-1.6 1.7v3.9H11v-7.6Z" fill="#FFFFFF" />
        </svg>
      );

    case 'youtube':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <rect x="2" y="5" width="20" height="14" rx="4" fill="#FF0000" />
          <path d="M10 9.2 15.6 12 10 14.8V9.2Z" fill="#FFFFFF" />
        </svg>
      );

    case 'gitlab':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M12 20.5 15.7 9.2H8.3L12 20.5Z" fill="#E24329" />
          <path d="M12 20.5 8.3 9.2H3.1L12 20.5Z" fill="#FC6D26" />
          <path d="M3.1 9.2 2 12.7c-.1.4 0 .8.3 1l9.7 6.8L3.1 9.2Z" fill="#FCA326" />
          <path d="M3.1 9.2h5.2L6.1 3.7c-.2-.4-.8-.4-1 0L3.1 9.2Z" fill="#E24329" />
          <path d="M12 20.5l3.7-11.3h5.2L12 20.5Z" fill="#FC6D26" />
          <path d="M20.9 9.2 22 12.7c.1.4 0 .8-.3 1L12 20.5l8.9-11.3Z" fill="#FCA326" />
          <path d="M20.9 9.2h-5.2l2.2-5.5c.2-.4.8-.4 1 0l2 5.5Z" fill="#E24329" />
        </svg>
      );

    case 'supabase':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M13.3 21.1c-.5.6-1.5.3-1.5-.5V13h7.8c1 0 1.6 1.2.9 1.9l-7.2 6.2Z" fill="#3ECF8E" />
          <path d="M10.7 2.9c.5-.6 1.5-.3 1.5.5V11H4.4c-1 0-1.6-1.2-.9-1.9l7.2-6.2Z" fill="#24B47E" />
        </svg>
      );

    case 'zoom':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <rect x="2" y="2" width="20" height="20" rx="5" fill="#2D8CFF" />
          <rect x="5.5" y="8.2" width="9" height="7.6" rx="1.6" fill="#FFFFFF" />
          <path d="M15.3 10.6 19 8.4v7.2l-3.7-2.2v-2.8Z" fill="#FFFFFF" />
        </svg>
      );

    case 'whatsapp':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M12 2.5a9.3 9.3 0 0 0-8 14.1L2.7 21l4.6-1.2A9.3 9.3 0 1 0 12 2.5Z" fill="#25D366" />
          <path d="M9.6 8.3c-.2-.5-.4-.5-.7-.5h-.6c-.2 0-.6.1-.9.4-.3.3-1.1 1.1-1.1 2.6s1.1 3 1.3 3.2c.2.2 2.1 3.4 5.2 4.6 2.6 1 3.1.8 3.6.7.6-.1 1.8-.7 2-1.4.3-.7.3-1.3.2-1.4-.1-.1-.3-.2-.6-.4l-1.9-.9c-.3-.1-.5-.1-.7.2l-.8 1c-.2.2-.4.2-.7.1-.3-.2-1.3-.5-2.5-1.5-.9-.8-1.5-1.8-1.7-2.1-.2-.3 0-.5.1-.6l.5-.6c.2-.2.2-.4.3-.6.1-.2 0-.4 0-.6l-.8-1.7Z" fill="#FFFFFF" />
        </svg>
      );

    case 'telegram':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <circle cx="12" cy="12" r="9.5" fill="#26A5E4" />
          <path d="M16.9 7.8 6.4 11.9c-.7.3-.7.7-.1.9l2.7.8 6.2-3.9c.3-.2.6-.1.3.1l-5 4.5-.2 2.8c.3 0 .4-.1.6-.3l1.4-1.3 2.8 2.1c.5.3.9.1 1-.5l1.8-8.6c.2-.8-.3-1.1-1-.7Z" fill="#FFFFFF" />
        </svg>
      );

    case 'outlook':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <rect x="8" y="4" width="13" height="16" rx="2" fill="#0078D4" />
          <path d="M8 7l6.5 4.5L21 7" stroke="#FFFFFF" strokeWidth="1.4" />
          <rect x="3" y="6.5" width="10.5" height="11" rx="2" fill="#0364B8" />
          <circle cx="8.25" cy="12" r="2.7" stroke="#FFFFFF" strokeWidth="1.6" />
        </svg>
      );

    default:
      return null;
  }
}

export function AppLogo({
  slug,
  logoUrl,
  size = 20,
  framed = false,
  className = '',
}: {
  slug?: string | null;
  /** Optional live HTTPS logo URL from Composio API (used when no built-in brand SVG exists). */
  logoUrl?: string | null;
  size?: number;
  framed?: boolean;
  className?: string;
}) {
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [logoUrl, slug]);

  const normalized = inferToolkitSlug(slug);
  const meta = APP_BRAND_META[normalized];
  const fallbackColors = paletteForSlug(normalized || 'app');
  const innerSize = framed ? Math.round(size * 0.64) : size;
  const svg = renderBrandSvg(normalized, innerSize);

  const safeImgUrl =
    !svg && !imgFailed && typeof logoUrl === 'string' && logoUrl.startsWith('https://')
      ? logoUrl
      : null;

  const content = svg ? (
    svg
  ) : safeImgUrl ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={safeImgUrl}
      alt=""
      width={innerSize}
      height={innerSize}
      referrerPolicy="no-referrer"
      loading="lazy"
      onError={() => setImgFailed(true)}
      className="object-contain"
      style={{ width: innerSize, height: innerSize }}
    />
  ) : (
    <span
      className="font-bold uppercase tracking-tight"
      style={{
        fontSize: Math.max(9, Math.round(innerSize * 0.52)),
        color: meta?.color || fallbackColors.color,
      }}
    >
      {(normalized || 'AP').slice(0, 2)}
    </span>
  );

  if (framed) {
    return (
      <span
        className={`inline-flex flex-shrink-0 items-center justify-center overflow-hidden rounded-lg border border-[var(--border)] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.06)] ${className}`}
        style={{ width: size, height: size }}
        title={meta?.name || normalized}
      >
        {content}
      </span>
    );
  }

  if (svg || safeImgUrl) {
    return (
      <span
        className={`inline-flex flex-shrink-0 items-center justify-center overflow-hidden ${className}`}
        style={{ width: size, height: size }}
        title={meta?.name || normalized}
      >
        {content}
      </span>
    );
  }

  return (
    <span
      className={`inline-flex flex-shrink-0 items-center justify-center rounded-md font-bold uppercase ${className}`}
      style={{
        width: size,
        height: size,
        fontSize: Math.max(9, Math.round(size * 0.42)),
        background: meta?.bgTint || fallbackColors.bg,
        color: meta?.color || fallbackColors.color,
      }}
      title={meta?.name || normalized}
    >
      {(normalized || 'AP').slice(0, 2)}
    </span>
  );
}
