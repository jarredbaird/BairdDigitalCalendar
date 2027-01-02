import { addDays, dayKey, daysBetween } from "./dates";
import { MealCategory, Meals, PlannedMeal, Recipe } from "./store";

export function isPlannedOn(meal: PlannedMeal, day: string): boolean {
  if (meal.skip.includes(day)) return false;
  if (meal.date === day) return true;
  if (!meal.everyDays || day < meal.date) return false;
  if (meal.until && day > meal.until) return false;
  return daysBetween(meal.date, day) % meal.everyDays === 0;
}

export function mealsOn(meals: Meals, day: string, category: string) {
  return meals.plan.filter(
    (meal) => meal.category === category && isPlannedOn(meal, day),
  );
}

/** Takes a meal off one day, and leaves its other days alone. */
export function withoutDay(meals: Meals, id: string, day: string): Meals {
  return {
    ...meals,
    plan: meals.plan.flatMap((meal) => {
      if (meal.id !== id) return [meal];
      return meal.everyDays ? [{ ...meal, skip: [...meal.skip, day] }] : [];
    }),
  };
}

/** The ingredients for a week, with how many of its meals need each one. */
export function shoppingList(
  meals: Meals,
  recipes: Recipe[],
  weekStart: Date,
): { line: string; meals: number }[] {
  const counts = new Map<string, { line: string; meals: number }>();
  for (let n = 0; n < 7; n++) {
    const day = dayKey(addDays(weekStart, n));
    for (const meal of meals.plan) {
      if (!isPlannedOn(meal, day)) continue;
      const recipe = recipes.find((r) => r.id === meal.recipeId);
      for (const line of ingredientLines(recipe)) {
        const key = line.toLowerCase();
        const found = counts.get(key) || { line, meals: 0 };
        counts.set(key, { ...found, meals: found.meals + 1 });
      }
    }
  }
  return Array.from(counts.values()).sort((a, b) =>
    a.line.localeCompare(b.line),
  );
}

export function ingredientLines(recipe: Recipe | undefined): string[] {
  return (recipe?.ingredients || "")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
}

export function categoryOf(categories: MealCategory[], id: string) {
  return categories.find((category) => category.id === id);
}
