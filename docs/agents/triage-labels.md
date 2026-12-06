# Triage Labels

The skills speak in five canonical triage roles. This file maps each role to the label string used in this repo's GitLab project.

| Skill's role         | Our label          | Meaning                                                     |
| -------------------- | ------------------ | ----------------------------------------------------------- |
| `needs-triage`       | `to-review`        | New, nobody has looked at it yet                            |
| `needs-info`         | `waiting-for-info` | Something is missing; waiting for the reporter              |
| `ready-for-agent`    | `ready-for-claude` | Fully described; Claude can build it without asking         |
| `ready-for-human`    | `needs-a-human`    | Needs a person (accounts, cluster access, choices)          |
| `wontfix`            | `wont-do`          | Will not be done                                            |

When a skill mentions a role (e.g. "apply the ready-for-agent label"), apply the matching label from the middle column.
