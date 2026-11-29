export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "17.1"
  }
  public: {
    Tables: {
      achievements: {
        Row: {
          date: string | null
          date_precision: string | null
          id: string
          sort: number | null
          text: string | null
          url: string | null
          user_id: string
        }
        Insert: {
          date?: string | null
          date_precision?: string | null
          id?: string
          sort?: number | null
          text?: string | null
          url?: string | null
          user_id: string
        }
        Update: {
          date?: string | null
          date_precision?: string | null
          id?: string
          sort?: number | null
          text?: string | null
          url?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "achievements_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      ai_usage: {
        Row: {
          cached_tokens: number | null
          cost_usd: number
          created_at: string | null
          error: string | null
          id: number
          input_tokens: number | null
          is_system: boolean
          latency_ms: number | null
          model: string
          ok: boolean
          output_tokens: number | null
          provider: string
          task: string
          tool_calls: Json | null
          user_id: string | null
        }
        Insert: {
          cached_tokens?: number | null
          cost_usd?: number
          created_at?: string | null
          error?: string | null
          id?: number
          input_tokens?: number | null
          is_system?: boolean
          latency_ms?: number | null
          model: string
          ok: boolean
          output_tokens?: number | null
          provider: string
          task: string
          tool_calls?: Json | null
          user_id?: string | null
        }
        Update: {
          cached_tokens?: number | null
          cost_usd?: number
          created_at?: string | null
          error?: string | null
          id?: number
          input_tokens?: number | null
          is_system?: boolean
          latency_ms?: number | null
          model?: string
          ok?: boolean
          output_tokens?: number | null
          provider?: string
          task?: string
          tool_calls?: Json | null
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "ai_usage_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      app_errors: {
        Row: {
          at: string
          digest: string | null
          id: number
          kind: string
          message: string | null
          method: string | null
          path: string | null
        }
        Insert: {
          at?: string
          digest?: string | null
          id?: number
          kind?: string
          message?: string | null
          method?: string | null
          path?: string | null
        }
        Update: {
          at?: string
          digest?: string | null
          id?: number
          kind?: string
          message?: string | null
          method?: string | null
          path?: string | null
        }
        Relationships: []
      }
      applications: {
        Row: {
          applied_at: string | null
          company: string | null
          cover_letter_id: string | null
          created_at: string | null
          id: string
          job_id: string | null
          job_url: string | null
          next_action_at: string | null
          notes: string | null
          resume_version_id: string | null
          role: string | null
          status: Database["public"]["Enums"]["app_status"]
          updated_at: string | null
          user_id: string
          via: string | null
        }
        Insert: {
          applied_at?: string | null
          company?: string | null
          cover_letter_id?: string | null
          created_at?: string | null
          id?: string
          job_id?: string | null
          job_url?: string | null
          next_action_at?: string | null
          notes?: string | null
          resume_version_id?: string | null
          role?: string | null
          status?: Database["public"]["Enums"]["app_status"]
          updated_at?: string | null
          user_id: string
          via?: string | null
        }
        Update: {
          applied_at?: string | null
          company?: string | null
          cover_letter_id?: string | null
          created_at?: string | null
          id?: string
          job_id?: string | null
          job_url?: string | null
          next_action_at?: string | null
          notes?: string | null
          resume_version_id?: string | null
          role?: string | null
          status?: Database["public"]["Enums"]["app_status"]
          updated_at?: string | null
          user_id?: string
          via?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "applications_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "jobs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "applications_resume_version_id_fkey"
            columns: ["resume_version_id"]
            isOneToOne: false
            referencedRelation: "resume_versions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "applications_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      ats_boards: {
        Row: {
          active: boolean | null
          ats_type: string
          company: string | null
          country_hint: string | null
          discovered_from: string | null
          id: number
          last_crawled_at: string | null
          token: string
        }
        Insert: {
          active?: boolean | null
          ats_type: string
          company?: string | null
          country_hint?: string | null
          discovered_from?: string | null
          id?: number
          last_crawled_at?: string | null
          token: string
        }
        Update: {
          active?: boolean | null
          ats_type?: string
          company?: string | null
          country_hint?: string | null
          discovered_from?: string | null
          id?: number
          last_crawled_at?: string | null
          token?: string
        }
        Relationships: []
      }
      bullets: {
        Row: {
          embedding: string | null
          id: string
          metrics: string[] | null
          owner_id: string
          owner_type: string
          skills: string[] | null
          sort: number
          source: Database["public"]["Enums"]["item_source"]
          text: string
          user_id: string
          verified: boolean
        }
        Insert: {
          embedding?: string | null
          id?: string
          metrics?: string[] | null
          owner_id: string
          owner_type: string
          skills?: string[] | null
          sort?: number
          source: Database["public"]["Enums"]["item_source"]
          text: string
          user_id: string
          verified?: boolean
        }
        Update: {
          embedding?: string | null
          id?: string
          metrics?: string[] | null
          owner_id?: string
          owner_type?: string
          skills?: string[] | null
          sort?: number
          source?: Database["public"]["Enums"]["item_source"]
          text?: string
          user_id?: string
          verified?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "bullets_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      certifications: {
        Row: {
          id: string
          issued_on: string | null
          issued_precision: string | null
          issuer: string | null
          name: string | null
          sort: number | null
          url: string | null
          user_id: string
        }
        Insert: {
          id?: string
          issued_on?: string | null
          issued_precision?: string | null
          issuer?: string | null
          name?: string | null
          sort?: number | null
          url?: string | null
          user_id: string
        }
        Update: {
          id?: string
          issued_on?: string | null
          issued_precision?: string | null
          issuer?: string | null
          name?: string | null
          sort?: number | null
          url?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "certifications_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      companies: {
        Row: {
          aliases: string[] | null
          ats_token: string | null
          ats_type: string | null
          careers_url: string | null
          country_hint: string | null
          created_at: string | null
          domain: string | null
          id: string
          name: string
          name_key: string | null
        }
        Insert: {
          aliases?: string[] | null
          ats_token?: string | null
          ats_type?: string | null
          careers_url?: string | null
          country_hint?: string | null
          created_at?: string | null
          domain?: string | null
          id?: string
          name: string
          name_key?: string | null
        }
        Update: {
          aliases?: string[] | null
          ats_token?: string | null
          ats_type?: string | null
          careers_url?: string | null
          country_hint?: string | null
          created_at?: string | null
          domain?: string | null
          id?: string
          name?: string
          name_key?: string | null
        }
        Relationships: []
      }
      company_intel: {
        Row: {
          brief: Json | null
          citations: Json | null
          company_key: string
          cost_usd: number | null
          fetched_at: string | null
        }
        Insert: {
          brief?: Json | null
          citations?: Json | null
          company_key: string
          cost_usd?: number | null
          fetched_at?: string | null
        }
        Update: {
          brief?: Json | null
          citations?: Json | null
          company_key?: string
          cost_usd?: number | null
          fetched_at?: string | null
        }
        Relationships: []
      }
      education: {
        Row: {
          degree: string | null
          details: string | null
          end_date: string | null
          end_precision: string | null
          field: string | null
          grade: string | null
          id: string
          institution: string | null
          sort: number | null
          start_date: string | null
          start_precision: string | null
          user_id: string
        }
        Insert: {
          degree?: string | null
          details?: string | null
          end_date?: string | null
          end_precision?: string | null
          field?: string | null
          grade?: string | null
          id?: string
          institution?: string | null
          sort?: number | null
          start_date?: string | null
          start_precision?: string | null
          user_id: string
        }
        Update: {
          degree?: string | null
          details?: string | null
          end_date?: string | null
          end_precision?: string | null
          field?: string | null
          grade?: string | null
          id?: string
          institution?: string | null
          sort?: number | null
          start_date?: string | null
          start_precision?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "education_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      experiences: {
        Row: {
          company: string
          created_at: string | null
          description: string | null
          employment_type: string | null
          end_date: string | null
          end_precision: string | null
          id: string
          is_current: boolean | null
          location: string | null
          sort: number
          source: Database["public"]["Enums"]["item_source"]
          start_date: string | null
          start_precision: string | null
          title: string
          user_id: string
          verified: boolean
        }
        Insert: {
          company: string
          created_at?: string | null
          description?: string | null
          employment_type?: string | null
          end_date?: string | null
          end_precision?: string | null
          id?: string
          is_current?: boolean | null
          location?: string | null
          sort?: number
          source: Database["public"]["Enums"]["item_source"]
          start_date?: string | null
          start_precision?: string | null
          title: string
          user_id: string
          verified?: boolean
        }
        Update: {
          company?: string
          created_at?: string | null
          description?: string | null
          employment_type?: string | null
          end_date?: string | null
          end_precision?: string | null
          id?: string
          is_current?: boolean | null
          location?: string | null
          sort?: number
          source?: Database["public"]["Enums"]["item_source"]
          start_date?: string | null
          start_precision?: string | null
          title?: string
          user_id?: string
          verified?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "experiences_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      extension_tokens: {
        Row: {
          created_at: string | null
          id: string
          label: string | null
          last_used_at: string | null
          revoked_at: string | null
          token_hash: string
          user_id: string
        }
        Insert: {
          created_at?: string | null
          id?: string
          label?: string | null
          last_used_at?: string | null
          revoked_at?: string | null
          token_hash: string
          user_id: string
        }
        Update: {
          created_at?: string | null
          id?: string
          label?: string | null
          last_used_at?: string | null
          revoked_at?: string | null
          token_hash?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "extension_tokens_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      feature_flags: {
        Row: {
          enabled: boolean
          key: string
          note: string | null
          updated_at: string
        }
        Insert: {
          enabled?: boolean
          key: string
          note?: string | null
          updated_at?: string
        }
        Update: {
          enabled?: boolean
          key?: string
          note?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      generated_docs: {
        Row: {
          content: Json
          created_at: string | null
          id: string
          job_id: string | null
          type: string
          user_id: string
        }
        Insert: {
          content: Json
          created_at?: string | null
          id?: string
          job_id?: string | null
          type: string
          user_id: string
        }
        Update: {
          content?: Json
          created_at?: string | null
          id?: string
          job_id?: string | null
          type?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "generated_docs_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "jobs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "generated_docs_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      github_imports: {
        Row: {
          id: string
          imported_at: string | null
          repos: Json | null
          user_id: string
          username: string | null
        }
        Insert: {
          id?: string
          imported_at?: string | null
          repos?: Json | null
          user_id: string
          username?: string | null
        }
        Update: {
          id?: string
          imported_at?: string | null
          repos?: Json | null
          user_id?: string
          username?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "github_imports_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      ingestion_runs: {
        Row: {
          cost_usd: number | null
          errors: Json | null
          fetched: number | null
          finished_at: string | null
          id: string
          inserted: number | null
          params: Json | null
          source: string | null
          started_at: string | null
          updated: number | null
        }
        Insert: {
          cost_usd?: number | null
          errors?: Json | null
          fetched?: number | null
          finished_at?: string | null
          id?: string
          inserted?: number | null
          params?: Json | null
          source?: string | null
          started_at?: string | null
          updated?: number | null
        }
        Update: {
          cost_usd?: number | null
          errors?: Json | null
          fetched?: number | null
          finished_at?: string | null
          id?: string
          inserted?: number | null
          params?: Json | null
          source?: string | null
          started_at?: string | null
          updated?: number | null
        }
        Relationships: []
      }
      job_matches: {
        Row: {
          breakdown: Json
          computed_at: string | null
          explanation: Json | null
          job_id: string
          score: number
          state: string
          user_id: string
        }
        Insert: {
          breakdown: Json
          computed_at?: string | null
          explanation?: Json | null
          job_id: string
          score: number
          state?: string
          user_id: string
        }
        Update: {
          breakdown?: Json
          computed_at?: string | null
          explanation?: Json | null
          job_id?: string
          score?: number
          state?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "job_matches_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "jobs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "job_matches_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      job_sightings: {
        Row: {
          job_id: string
          raw_post_id: string
          seen_at: string | null
          source_id: string | null
        }
        Insert: {
          job_id: string
          raw_post_id: string
          seen_at?: string | null
          source_id?: string | null
        }
        Update: {
          job_id?: string
          raw_post_id?: string
          seen_at?: string | null
          source_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "job_sightings_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "jobs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "job_sightings_raw_post_id_fkey"
            columns: ["raw_post_id"]
            isOneToOne: false
            referencedRelation: "raw_posts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "job_sightings_source_id_fkey"
            columns: ["source_id"]
            isOneToOne: false
            referencedRelation: "sources"
            referencedColumns: ["id"]
          },
        ]
      }
      jobs: {
        Row: {
          added_by: string | null
          apply_options: Json | null
          apply_priority: number
          apply_url: string | null
          ats_board_token: string | null
          ats_type: string | null
          city: string | null
          company: string
          company_domain: string | null
          company_id: string | null
          company_key: string | null
          company_logo: string | null
          country: string | null
          deadline: string | null
          dedupe_key: string
          description: string | null
          eligibility: Json | null
          embedding: string | null
          employment_type: string | null
          first_seen_at: string | null
          id: string
          is_active: boolean
          last_checked_at: string | null
          last_seen_at: string | null
          location_raw: string | null
          missed_crawls: number
          official_url: string | null
          posted_at: string | null
          raw: Json | null
          remote: Database["public"]["Enums"]["remote_type"] | null
          req: Json | null
          salary_currency: string | null
          salary_max: number | null
          salary_min: number | null
          salary_period: string | null
          salary_source: string | null
          scam_reasons: Json
          scam_score: number
          seen_count: number
          seniority: string | null
          skills: string[] | null
          source: string
          source_job_id: string | null
          sources: string[]
          title: string
          verification: string
          years_max: number | null
          years_min: number | null
        }
        Insert: {
          added_by?: string | null
          apply_options?: Json | null
          apply_priority?: number
          apply_url?: string | null
          ats_board_token?: string | null
          ats_type?: string | null
          city?: string | null
          company: string
          company_domain?: string | null
          company_id?: string | null
          company_key?: string | null
          company_logo?: string | null
          country?: string | null
          deadline?: string | null
          dedupe_key: string
          description?: string | null
          eligibility?: Json | null
          embedding?: string | null
          employment_type?: string | null
          first_seen_at?: string | null
          id?: string
          is_active?: boolean
          last_checked_at?: string | null
          last_seen_at?: string | null
          location_raw?: string | null
          missed_crawls?: number
          official_url?: string | null
          posted_at?: string | null
          raw?: Json | null
          remote?: Database["public"]["Enums"]["remote_type"] | null
          req?: Json | null
          salary_currency?: string | null
          salary_max?: number | null
          salary_min?: number | null
          salary_period?: string | null
          salary_source?: string | null
          scam_reasons?: Json
          scam_score?: number
          seen_count?: number
          seniority?: string | null
          skills?: string[] | null
          source: string
          source_job_id?: string | null
          sources?: string[]
          title: string
          verification?: string
          years_max?: number | null
          years_min?: number | null
        }
        Update: {
          added_by?: string | null
          apply_options?: Json | null
          apply_priority?: number
          apply_url?: string | null
          ats_board_token?: string | null
          ats_type?: string | null
          city?: string | null
          company?: string
          company_domain?: string | null
          company_id?: string | null
          company_key?: string | null
          company_logo?: string | null
          country?: string | null
          deadline?: string | null
          dedupe_key?: string
          description?: string | null
          eligibility?: Json | null
          embedding?: string | null
          employment_type?: string | null
          first_seen_at?: string | null
          id?: string
          is_active?: boolean
          last_checked_at?: string | null
          last_seen_at?: string | null
          location_raw?: string | null
          missed_crawls?: number
          official_url?: string | null
          posted_at?: string | null
          raw?: Json | null
          remote?: Database["public"]["Enums"]["remote_type"] | null
          req?: Json | null
          salary_currency?: string | null
          salary_max?: number | null
          salary_min?: number | null
          salary_period?: string | null
          salary_source?: string | null
          scam_reasons?: Json
          scam_score?: number
          seen_count?: number
          seniority?: string | null
          skills?: string[] | null
          source?: string
          source_job_id?: string | null
          sources?: string[]
          title?: string
          verification?: string
          years_max?: number | null
          years_min?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "jobs_added_by_fkey"
            columns: ["added_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "jobs_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      market_pulse: {
        Row: {
          citations: Json | null
          fetched_at: string | null
          key: string
          summary: Json | null
        }
        Insert: {
          citations?: Json | null
          fetched_at?: string | null
          key: string
          summary?: Json | null
        }
        Update: {
          citations?: Json | null
          fetched_at?: string | null
          key?: string
          summary?: Json | null
        }
        Relationships: []
      }
      missing_info: {
        Row: {
          code: string | null
          created_at: string | null
          id: string
          message: string
          path: string
          resolved: boolean
          severity: string
          user_id: string
        }
        Insert: {
          code?: string | null
          created_at?: string | null
          id?: string
          message: string
          path: string
          resolved?: boolean
          severity: string
          user_id: string
        }
        Update: {
          code?: string | null
          created_at?: string | null
          id?: string
          message?: string
          path?: string
          resolved?: boolean
          severity?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "missing_info_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      preferences: {
        Row: {
          branch: string | null
          cgpa: number | null
          cities: string[]
          countries: string[]
          degree: string | null
          employment_types: string[] | null
          graduation_year: number | null
          industries: string[] | null
          needs_visa_sponsorship: boolean | null
          notice_period_days: number | null
          open_to_relocate: boolean | null
          remote_pref: Database["public"]["Enums"]["remote_type"][]
          salary_currency: string | null
          salary_min: number | null
          salary_period: string | null
          seniority: string | null
          target_titles: string[]
          updated_at: string
          user_id: string
          years_experience: number | null
        }
        Insert: {
          branch?: string | null
          cgpa?: number | null
          cities?: string[]
          countries?: string[]
          degree?: string | null
          employment_types?: string[] | null
          graduation_year?: number | null
          industries?: string[] | null
          needs_visa_sponsorship?: boolean | null
          notice_period_days?: number | null
          open_to_relocate?: boolean | null
          remote_pref?: Database["public"]["Enums"]["remote_type"][]
          salary_currency?: string | null
          salary_min?: number | null
          salary_period?: string | null
          seniority?: string | null
          target_titles?: string[]
          updated_at?: string
          user_id: string
          years_experience?: number | null
        }
        Update: {
          branch?: string | null
          cgpa?: number | null
          cities?: string[]
          countries?: string[]
          degree?: string | null
          employment_types?: string[] | null
          graduation_year?: number | null
          industries?: string[] | null
          needs_visa_sponsorship?: boolean | null
          notice_period_days?: number | null
          open_to_relocate?: boolean | null
          remote_pref?: Database["public"]["Enums"]["remote_type"][]
          salary_currency?: string | null
          salary_min?: number | null
          salary_period?: string | null
          seniority?: string | null
          target_titles?: string[]
          updated_at?: string
          user_id?: string
          years_experience?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "preferences_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          created_at: string
          email: string
          email_digest: boolean
          full_name: string | null
          id: string
          last_digest_at: string | null
          last_seen_feed_at: string | null
          onboarding_step: string
          plan: string
          role: Database["public"]["Enums"]["user_role"]
        }
        Insert: {
          created_at?: string
          email: string
          email_digest?: boolean
          full_name?: string | null
          id: string
          last_digest_at?: string | null
          last_seen_feed_at?: string | null
          onboarding_step?: string
          plan?: string
          role?: Database["public"]["Enums"]["user_role"]
        }
        Update: {
          created_at?: string
          email?: string
          email_digest?: boolean
          full_name?: string | null
          id?: string
          last_digest_at?: string | null
          last_seen_feed_at?: string | null
          onboarding_step?: string
          plan?: string
          role?: Database["public"]["Enums"]["user_role"]
        }
        Relationships: []
      }
      projects: {
        Row: {
          created_at: string | null
          description: string | null
          embedding: string | null
          end_date: string | null
          end_precision: string | null
          id: string
          name: string
          repo_url: string | null
          sort: number
          source: Database["public"]["Enums"]["item_source"]
          start_date: string | null
          start_precision: string | null
          tech: string[] | null
          url: string | null
          user_id: string
          verified: boolean
        }
        Insert: {
          created_at?: string | null
          description?: string | null
          embedding?: string | null
          end_date?: string | null
          end_precision?: string | null
          id?: string
          name: string
          repo_url?: string | null
          sort?: number
          source: Database["public"]["Enums"]["item_source"]
          start_date?: string | null
          start_precision?: string | null
          tech?: string[] | null
          url?: string | null
          user_id: string
          verified?: boolean
        }
        Update: {
          created_at?: string | null
          description?: string | null
          embedding?: string | null
          end_date?: string | null
          end_precision?: string | null
          id?: string
          name?: string
          repo_url?: string | null
          sort?: number
          source?: Database["public"]["Enums"]["item_source"]
          start_date?: string | null
          start_precision?: string | null
          tech?: string[] | null
          url?: string | null
          user_id?: string
          verified?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "projects_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      rate_limits: {
        Row: {
          count: number
          key: string
          window_start: string
        }
        Insert: {
          count?: number
          key: string
          window_start: string
        }
        Update: {
          count?: number
          key?: string
          window_start?: string
        }
        Relationships: []
      }
      raw_posts: {
        Row: {
          content_hash: string
          error: string | null
          external_id: string
          extraction: Json | null
          fetched_at: string | null
          id: string
          image_urls: string[] | null
          links: string[] | null
          posted_at: string | null
          source_id: string | null
          stage: string
          text: string | null
          url: string | null
          attempts: number
          processed_at: string | null
        }
        Insert: {
          content_hash: string
          error?: string | null
          external_id: string
          extraction?: Json | null
          fetched_at?: string | null
          id?: string
          image_urls?: string[] | null
          links?: string[] | null
          posted_at?: string | null
          source_id?: string | null
          stage?: string
          text?: string | null
          url?: string | null
          attempts?: number
          processed_at?: string | null
        }
        Update: {
          content_hash?: string
          error?: string | null
          external_id?: string
          extraction?: Json | null
          fetched_at?: string | null
          id?: string
          image_urls?: string[] | null
          links?: string[] | null
          posted_at?: string | null
          source_id?: string | null
          stage?: string
          text?: string | null
          url?: string | null
          attempts?: number
          processed_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "raw_posts_source_id_fkey"
            columns: ["source_id"]
            isOneToOne: false
            referencedRelation: "sources"
            referencedColumns: ["id"]
          },
        ]
      }
      recall_audits: {
        Row: {
          found: number | null
          id: number
          misses: Json | null
          recall: number | null
          run_at: string | null
          sample_size: number | null
          segment: string | null
        }
        Insert: {
          found?: number | null
          id?: number
          misses?: Json | null
          recall?: number | null
          run_at?: string | null
          sample_size?: number | null
          segment?: string | null
        }
        Update: {
          found?: number | null
          id?: number
          misses?: Json | null
          recall?: number | null
          run_at?: string | null
          sample_size?: number | null
          segment?: string | null
        }
        Relationships: []
      }
      resume_scores: {
        Row: {
          computed_at: string
          rubric: Json
          user_id: string
          vault_hash: string
        }
        Insert: {
          computed_at?: string
          rubric: Json
          user_id: string
          vault_hash: string
        }
        Update: {
          computed_at?: string
          rubric?: Json
          user_id?: string
          vault_hash?: string
        }
        Relationships: [
          {
            foreignKeyName: "resume_scores_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      resume_versions: {
        Row: {
          ats_score: number | null
          created_at: string | null
          critique: Json | null
          doc: Json
          docx_path: string | null
          id: string
          job_id: string | null
          job_snapshot: Json | null
          keyword_coverage: Json | null
          kind: string
          page_count: number | null
          parent_id: string | null
          pdf_path: string | null
          provenance: Json
          score_before: number | null
          score_breakdown: Json | null
          status: string
          task_id: string | null
          template: string
          title: string | null
          updated_at: string
          user_id: string
        }
        Insert: {
          ats_score?: number | null
          created_at?: string | null
          critique?: Json | null
          doc: Json
          docx_path?: string | null
          id?: string
          job_id?: string | null
          job_snapshot?: Json | null
          keyword_coverage?: Json | null
          kind: string
          page_count?: number | null
          parent_id?: string | null
          pdf_path?: string | null
          provenance: Json
          score_before?: number | null
          score_breakdown?: Json | null
          status?: string
          task_id?: string | null
          template?: string
          title?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          ats_score?: number | null
          created_at?: string | null
          critique?: Json | null
          doc?: Json
          docx_path?: string | null
          id?: string
          job_id?: string | null
          job_snapshot?: Json | null
          keyword_coverage?: Json | null
          kind?: string
          page_count?: number | null
          parent_id?: string | null
          pdf_path?: string | null
          provenance?: Json
          score_before?: number | null
          score_breakdown?: Json | null
          status?: string
          task_id?: string | null
          template?: string
          title?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "resume_versions_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "jobs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "resume_versions_parent_id_fkey"
            columns: ["parent_id"]
            isOneToOne: false
            referencedRelation: "resume_versions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "resume_versions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      salary_cache: {
        Row: {
          data: Json | null
          fetched_at: string | null
          key: string
          sources: Json | null
        }
        Insert: {
          data?: Json | null
          fetched_at?: string | null
          key: string
          sources?: Json | null
        }
        Update: {
          data?: Json | null
          fetched_at?: string | null
          key?: string
          sources?: Json | null
        }
        Relationships: []
      }
      scam_reports: {
        Row: {
          created_at: string | null
          id: string
          job_id: string
          reason: string | null
          user_id: string
        }
        Insert: {
          created_at?: string | null
          id?: string
          job_id: string
          reason?: string | null
          user_id: string
        }
        Update: {
          created_at?: string | null
          id?: string
          job_id?: string
          reason?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "scam_reports_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "jobs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "scam_reports_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      skill_demand: {
        Row: {
          city: string
          computed_at: string | null
          country: string
          family: string
          job_count: number | null
          prev_share: number | null
          share: number | null
          skill: string
          total: number
          trend: number | null
          window_days: number
        }
        Insert: {
          city?: string
          computed_at?: string | null
          country: string
          family?: string
          job_count?: number | null
          prev_share?: number | null
          share?: number | null
          skill: string
          total?: number
          trend?: number | null
          window_days: number
        }
        Update: {
          city?: string
          computed_at?: string | null
          country?: string
          family?: string
          job_count?: number | null
          prev_share?: number | null
          share?: number | null
          skill?: string
          total?: number
          trend?: number | null
          window_days?: number
        }
        Relationships: []
      }
      skills_canonical: {
        Row: {
          aliases: string[] | null
          category: string | null
          id: number
          name: string
        }
        Insert: {
          aliases?: string[] | null
          category?: string | null
          id?: number
          name: string
        }
        Update: {
          aliases?: string[] | null
          category?: string | null
          id?: number
          name?: string
        }
        Relationships: []
      }
      source_runs: {
        Row: {
          cost_usd: number | null
          error: string | null
          finished_at: string | null
          http_status: number | null
          id: number
          items_found: number | null
          items_new: number | null
          source_id: string | null
          started_at: string | null
        }
        Insert: {
          cost_usd?: number | null
          error?: string | null
          finished_at?: string | null
          http_status?: number | null
          id?: number
          items_found?: number | null
          items_new?: number | null
          source_id?: string | null
          started_at?: string | null
        }
        Update: {
          cost_usd?: number | null
          error?: string | null
          finished_at?: string | null
          http_status?: number | null
          id?: number
          items_found?: number | null
          items_new?: number | null
          source_id?: string | null
          started_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "source_runs_source_id_fkey"
            columns: ["source_id"]
            isOneToOne: false
            referencedRelation: "sources"
            referencedColumns: ["id"]
          },
        ]
      }
      sources: {
        Row: {
          consecutive_failures: number
          country_hint: string | null
          cursor: Json
          discovered_from: string | null
          handle: string
          id: string
          kind: string
          last_error: string | null
          last_success_at: string | null
          next_poll_at: string | null
          poll_interval_min: number
          quality: Json
          status: string
          tier: string
        }
        Insert: {
          consecutive_failures?: number
          country_hint?: string | null
          cursor?: Json
          discovered_from?: string | null
          handle: string
          id?: string
          kind: string
          last_error?: string | null
          last_success_at?: string | null
          next_poll_at?: string | null
          poll_interval_min?: number
          quality?: Json
          status?: string
          tier?: string
        }
        Update: {
          consecutive_failures?: number
          country_hint?: string | null
          cursor?: Json
          discovered_from?: string | null
          handle?: string
          id?: string
          kind?: string
          last_error?: string | null
          last_success_at?: string | null
          next_poll_at?: string | null
          poll_interval_min?: number
          quality?: Json
          status?: string
          tier?: string
        }
        Relationships: []
      }
      tasks: {
        Row: {
          created_at: string | null
          id: string
          message: string | null
          progress: number | null
          result: Json | null
          status: string
          type: string
          updated_at: string | null
          user_id: string | null
        }
        Insert: {
          created_at?: string | null
          id?: string
          message?: string | null
          progress?: number | null
          result?: Json | null
          status?: string
          type: string
          updated_at?: string | null
          user_id?: string | null
        }
        Update: {
          created_at?: string | null
          id?: string
          message?: string | null
          progress?: number | null
          result?: Json | null
          status?: string
          type?: string
          updated_at?: string | null
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "tasks_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      uploads: {
        Row: {
          created_at: string | null
          extracted_text: string | null
          file_name: string | null
          id: string
          mime: string | null
          parse_result: Json | null
          parse_status: string | null
          parseability: Json | null
          storage_path: string
          user_id: string
        }
        Insert: {
          created_at?: string | null
          extracted_text?: string | null
          file_name?: string | null
          id?: string
          mime?: string | null
          parse_result?: Json | null
          parse_status?: string | null
          parseability?: Json | null
          storage_path: string
          user_id: string
        }
        Update: {
          created_at?: string | null
          extracted_text?: string | null
          file_name?: string | null
          id?: string
          mime?: string | null
          parse_result?: Json | null
          parse_status?: string | null
          parseability?: Json | null
          storage_path?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "uploads_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      user_skills: {
        Row: {
          id: string
          level: string | null
          raw_name: string
          skill_id: number | null
          source: Database["public"]["Enums"]["item_source"]
          user_id: string
          verified: boolean | null
          years: number | null
        }
        Insert: {
          id?: string
          level?: string | null
          raw_name: string
          skill_id?: number | null
          source: Database["public"]["Enums"]["item_source"]
          user_id: string
          verified?: boolean | null
          years?: number | null
        }
        Update: {
          id?: string
          level?: string | null
          raw_name?: string
          skill_id?: number | null
          source?: Database["public"]["Enums"]["item_source"]
          user_id?: string
          verified?: boolean | null
          years?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "user_skills_skill_id_fkey"
            columns: ["skill_id"]
            isOneToOne: false
            referencedRelation: "skills_canonical"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "user_skills_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      vault_basics: {
        Row: {
          application_defaults: Json
          email: string | null
          embedding: string | null
          embedding_hash: string | null
          full_name: string | null
          headline: string | null
          links: Json
          location: string | null
          phone: string | null
          summary: string | null
          user_id: string
        }
        Insert: {
          application_defaults?: Json
          email?: string | null
          embedding?: string | null
          embedding_hash?: string | null
          full_name?: string | null
          headline?: string | null
          links?: Json
          location?: string | null
          phone?: string | null
          summary?: string | null
          user_id: string
        }
        Update: {
          application_defaults?: Json
          email?: string | null
          embedding?: string | null
          embedding_hash?: string | null
          full_name?: string | null
          headline?: string | null
          links?: Json
          location?: string | null
          phone?: string | null
          summary?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "vault_basics_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      upsert_company: { Args: { p_name: string; p_domain?: string | null; p_ats_type?: string | null; p_ats_token?: string | null }; Returns: string | null }
      record_sightings: { Args: { p: Json }; Returns: number }
      purge_raw_post_text: { Args: { p_days?: number }; Returns: number }
      harvester_source_stats: { Args: { p_since: string }; Returns: { source_id: string; posts: number; job_posts: number; jobs: number; scams: number }[] }
      find_official_job: { Args: { p_company: string; p_title: string; p_city?: string | null }; Returns: { id: string; apply_url: string | null; title: string; city: string | null; score: number }[] }
      claim_due_sources: { Args: { p_kinds: string[]; p_limit: number; p_lease_minutes?: number }; Returns: { consecutive_failures: number; country_hint: string | null; cursor: Json; discovered_from: string | null; handle: string; id: string; kind: string; last_error: string | null; last_success_at: string | null; next_poll_at: string | null; poll_interval_min: number; quality: Json; status: string; tier: string }[] }
      ai_spend_since: {
        Args: {
          p_exclude_admins?: boolean
          p_since: string
          p_system_only?: boolean
          p_user?: string
        }
        Returns: number
      }
      ai_task_count_since: {
        Args: { p_since: string; p_task: string; p_user: string }
        Returns: number
      }
      company_key: { Args: { name: string }; Returns: string }
      expire_old_jobs: { Args: never; Returns: number }
      extension_token_user: { Args: { p_hash: string }; Returns: string }
      ingest_jobs: { Args: { p: Json }; Returns: Json }
      is_admin: { Args: never; Returns: boolean }
      mark_board_misses: {
        Args: { p_ats: string; p_since: string; p_token: string }
        Returns: number
      }
      match_candidates: {
        Args: { p_countries: string[]; p_limit?: number; p_user: string }
        Returns: {
          added_by: string
          city: string
          company: string
          country: string
          eligibility: Json
          employment_type: string
          first_seen_at: string
          id: string
          posted_at: string
          remote: Database["public"]["Enums"]["remote_type"]
          req: Json
          salary_currency: string
          salary_max: number
          salary_min: number
          seniority: string
          similarity: number
          skills: string[]
          title: string
          verification: string
          years_max: number
          years_min: number
        }[]
      }
      rate_limit_hit: {
        Args: { p_key: string; p_limit: number; p_window_seconds: number }
        Returns: boolean
      }
      replace_matches: { Args: { p: Json; p_user: string }; Returns: number }
      save_vault: { Args: { p: Json }; Returns: undefined }
    }
    Enums: {
      app_status:
        | "saved"
        | "preparing"
        | "applied"
        | "assessment"
        | "interview"
        | "offer"
        | "rejected"
        | "withdrawn"
        | "ghosted"
      item_source: "resume_import" | "manual" | "github" | "ai_suggested"
      remote_type: "onsite" | "hybrid" | "remote" | "unknown"
      user_role: "user" | "admin"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      app_status: [
        "saved",
        "preparing",
        "applied",
        "assessment",
        "interview",
        "offer",
        "rejected",
        "withdrawn",
        "ghosted",
      ],
      item_source: ["resume_import", "manual", "github", "ai_suggested"],
      remote_type: ["onsite", "hybrid", "remote", "unknown"],
      user_role: ["user", "admin"],
    },
  },
} as const
