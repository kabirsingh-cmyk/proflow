-- Backoffice Agent proposals on the Flow bus (propose→confirm).
-- Extends flow_events entity_type check to include proposal.

alter table public.flow_events
  drop constraint if exists flow_events_entity_type_check;

alter table public.flow_events
  add constraint flow_events_entity_type_check
  check (entity_type in (
    'job', 'quote', 'invoice', 'assessment', 'customer',
    'parts_request', 'timesheet', 'proposal'
  ));

comment on constraint flow_events_entity_type_check on public.flow_events is
  'Includes proposal for Jobsflow Backoffice Agent propose→confirm events.';
