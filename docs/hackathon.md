# Hackathon

Innopolis University - Introduction to AI 2026 Fall

## Steps

1. Get a brief
2. Till 02/12/26 7 PM submit a single PDF file with all team allocations in Telegram chat
3. Till 03/12/26 8:50 AM submit a `TeamName.PDF` presentation by one of team member to Moodle
4. On 03/12/26 since 11 AM defenses will start

## Teams

- Each team should consist of 5 members from any groups
- For each team assign a name and list IU emails of all members
- Not being in the this file till deadline means refusal in participation
- No retakes of a hackathon will be provided
- Less than 5 members is only possible in case of no available students willing to participate left

## Submission

Presentation should include:

- Slide with responsibilities of each member. If was inactive, mention it on slide
- Explanation of used algorithms
- Slide with Pros & Cons
- Slide with Future Work
- Slide with benchmark results
- Link to GitLab source code inside file. Use private repository till deadline and make public after the deadline
- Slide mentioning what extra functionality of other teams is used, if any

## Defenses

- The defenses will start at 11 AM and will last till evening
- The defenses will be organized in 2 parallel queues
- The order of defenses and auditoriums will be defined by instructors on defense day till 10:30 AM
- The defense order and queue do not depend on team name, order in file, etc.
- Each defense lasts for at most 10 minutes and is followed by 5 min Q&A session
- The timing is strict
- Each member should be physically present on defense except legally excused students (proof from DoE required).
- Demonstration of a prototype work is mandatory

## Grading Criteria

- Total 10%
  - Prototype demonstration (use benchmark) – 3%
  - Presentation quality – 1%
  - Methodology and algorithms explanation – 2%
  - Pros & Cons – 1%
  - Future Work – 1%
  - Individual impact – 2%
- Bonus: Problem-related extra functionality – 1%
  - 1 team has to create a benchmark that should be used by all teams for tests. This team will be granted 1 bonus point. For example easy, medium and hard inputs
  - Any own team functionality or shared and confirmed functionality for all teams
- The grade is calculated as the average grade from judges

## What is allowed and what is not

- You are allowed to use any technical stacks, LLMs, libraries, etc.
- You are expected to use algorithms learnt on Introduction to AI course. Not considered algorithms can be used additionally, but in a very limited way
- You are expected to understand parts implemented by you and general methodology
- You should develop a prototype in a short period of time, not a final product. Therefore, presence of small bugs, imperfect documentation, etc. are not a huge problem
- Your prototype should have working core functionality
- You are not allowed to commit academic misconduct (check Lecture 1)

## Brief

- **Topic:** Smart rebalancing and routing of shared scooters
- **Hypothetical industry partner:** An operator of an urban electric scooter-sharing service (similar to Whoosh, Urent, or Yandex Go).
- **Problem:** During the working day (not weekend) scooters are used by clients and left in different locations:
  - In the Morning (7-10 AM) people travel from their homes to public transport or directly to their final destinations (from Residential areas to Transport hubs, Universities)
  - During Daytime (10 AM – 5 PM) demand shifts toward the city center and areas with high business or tourist activity (Business centers and office clusters; Shopping malls and food court areas; Parks, waterfronts, and pedestrian streets)
  - In the Evening (5–10 PM) the flow of people reverses direction, with the addition of evening leisure activities (from Metro stations and transit stops to Residential areas or Streets with bars, restaurants, and cinemas or Embankments and parks)
  - During the Night (10 PM – 7 AM) — Collection, charging, and preparation for the morning. Demand is lowest during the night, and public transport is not operating and people use for different directions. The bulk of the rebalancing till morning
- The operator needs to transport scooters between locations using vans to ensure a balanced distribution. There are 150-200 scooters and 2-5 vans. Each van has a capacity of 10 scooters, but initially empty. Scooter battery lives for 20–50 km (40–75 minutes). The average scooter rental is 10-12 minutes
- Vans are located on the city map, no rural areas. The city map should be represented by weighted graph - travel time
- Rebalancing should happen before the next time slot (Morning, Daytime Evening, Night)
- The map weights is varying during the day because of traffic. Moreover, the prototype should allow to block some roads by simulation of events like car accidents, road repairs, etc.

## Required Functionality

You are expected to develop a system with the next functionality:

1. Determine which zones each van should visit and how many scooters to pick up or drop off at each location, such that:
   - All imbalances are resolved
   - The total distance traveled by all vans is minimized
   - The capacity of the vans is not exceeded
2. For each van, construct an optimal route (the order of visiting designated zones) and a path between zones along the city graph, taking into account traffic jams.
3. While the van is following the route, information is received that one of the roads is blocked (due to an car accident/road repairs). The system must be able to promptly re-plan the route.

## Expected Results

For each benchmark a system should have the following results:

1. An allocation plan (which van is assigned to which zones)
2. A route sheet for each van (the sequence of zones and the paths between them, including travel times)
3. A final metric 1: the total time to complete all tasks (the maximum time taken among all the vans)
4. A final metric 2: The total distance traveled by all vans

- Do not forget to add blocking of roads in real-time
- The results to be added to presentation
- Simulation of work also should be demonstrated

## Simplification

Assume that:

1. Only working days are considered
2. Recharging is happening automatically, no need to control it
3. Simulation of other vehicles/people to be ignored
4. Ignore bad weather conditions and wintertime
5. The city map should be simplified
6. Ignore competitors
7. Ignore damage or all vehicles, degrading batteries, van refueling, thieves
8. Attacking Godzilla, falling asteroids, alien invasion…

- You may decide to ignore some simplifications for extra functionality
