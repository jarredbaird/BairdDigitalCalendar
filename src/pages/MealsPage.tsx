import { useState } from "react";
import {
  addDays,
  dayKey,
  dayLabel,
  fromDayKey,
  startOfDay,
  startOfWeek,
} from "../lib/dates";
import { useLongPress, useNow, useSwipe } from "../lib/hooks";
import {
  categoryOf,
  ingredientLines,
  mealsOn,
  shoppingList,
  withoutDay,
} from "../lib/meals";
import {
  MealCategory,
  mealsDoc,
  newId,
  PlannedMeal,
  Recipe,
  recipesDoc,
  useDoc,
} from "../lib/store";
import {
  Choice,
  ColorPicker,
  ConfirmButton,
  Dialog,
  Field,
  Toggle,
} from "../ui";

type Slot = { day: string; category: string };
type Tab = "week" | "recipes" | "shopping";
/** The recipe form is open for a new recipe, maybe one to plan right away. */
type EditingRecipe = { recipe?: Recipe; category?: string; planFor?: Slot };

export default function MealsPage() {
  const meals = useDoc(mealsDoc);
  const recipes = useDoc(recipesDoc);
  const now = useNow(60 * 1000);
  const [tab, setTab] = useState<Tab>("week");
  const [week, setWeek] = useState(startOfWeek(now));
  const [picking, setPicking] = useState<Slot | null>(null);
  const [opened, setOpened] = useState<{ meal: PlannedMeal; day: string } | null>(
    null,
  );
  const [editing, setEditing] = useState<EditingRecipe | null>(null);
  const [showCategories, setShowCategories] = useState(false);
  const swipe = useSwipe((direction) => setWeek(addDays(week, direction * 7)));

  const visible = meals.categories.filter((category) => !category.hidden);
  const openedRecipe =
    opened && recipes.find((r) => r.id === opened.meal.recipeId);

  const plan = (recipe: Recipe, slot: Slot) =>
    mealsDoc.update((all) => ({
      ...all,
      plan: [
        ...all.plan,
        {
          id: newId(),
          recipeId: recipe.id,
          category: slot.category,
          date: slot.day,
          everyDays: 0,
          until: "",
          skip: [],
        },
      ],
    }));

  return (
    <div className="page">
      <header className="page-head">
        {tab === "recipes" ?
          <h1>Recipe box</h1>
        : <div className="row">
            <button
              className="round"
              aria-label="Last week"
              onClick={() => setWeek(addDays(week, -7))}>
              ‹
            </button>
            <button
              className="round"
              aria-label="Next week"
              onClick={() => setWeek(addDays(week, 7))}>
              ›
            </button>
            <h1>
              {dayLabel(week, { month: "short", day: "numeric" })} –{" "}
              {dayLabel(addDays(week, 6), { month: "short", day: "numeric" })}
            </h1>
            <button onClick={() => setWeek(startOfWeek(now))}>This week</button>
          </div>
        }
        <div className="row">
          <button onClick={() => setShowCategories(true)}>Categories</button>
          <Choice<Tab>
            options={[
              { value: "week", label: "Meal plan" },
              { value: "recipes", label: "Recipes" },
              { value: "shopping", label: "Shopping list" },
            ]}
            value={tab}
            onChange={setTab}
          />
        </div>
      </header>

      {tab === "week" && (
        <WeekPlan
          week={week}
          today={dayKey(startOfDay(now))}
          categories={visible}
          swipe={swipe}
          onPick={setPicking}
          onNew={(slot) => setEditing({ category: slot.category, planFor: slot })}
          onOpen={(meal, day) => setOpened({ meal, day })}
        />
      )}
      {tab === "recipes" && (
        <RecipeBox
          recipes={recipes}
          categories={meals.categories}
          onOpen={(recipe) => setEditing({ recipe })}
        />
      )}
      {tab === "shopping" && <ShoppingList week={week} />}

      {tab !== "shopping" && (
        <button
          className="add-button"
          aria-label="Add recipe"
          onClick={() => setEditing({})}>
          +
        </button>
      )}

      {picking && (
        <PickRecipe
          slot={picking}
          recipes={recipes}
          categories={meals.categories}
          onClose={() => setPicking(null)}
          onNew={() => {
            setEditing({ category: picking.category, planFor: picking });
            setPicking(null);
          }}
          onPick={(recipe) => {
            plan(recipe, picking);
            setPicking(null);
          }}
        />
      )}
      {opened && openedRecipe && (
        <MealDetails
          meal={opened.meal}
          day={opened.day}
          recipe={openedRecipe}
          onClose={() => setOpened(null)}
          onEdit={() => {
            setEditing({ recipe: openedRecipe });
            setOpened(null);
          }}
        />
      )}
      {editing && (
        <RecipeForm
          editing={editing}
          categories={meals.categories}
          onClose={() => setEditing(null)}
          onSaved={(recipe) => {
            if (editing.planFor) plan(recipe, editing.planFor);
            setEditing(null);
          }}
        />
      )}
      {showCategories && (
        <Categories
          categories={meals.categories}
          onClose={() => setShowCategories(false)}
        />
      )}
    </div>
  );
}

function WeekPlan(props: {
  week: Date;
  today: string;
  categories: MealCategory[];
  swipe: ReturnType<typeof useSwipe>;
  onPick: (slot: Slot) => void;
  onNew: (slot: Slot) => void;
  onOpen: (meal: PlannedMeal, day: string) => void;
}) {
  const meals = useDoc(mealsDoc);
  const recipes = useDoc(recipesDoc);
  const press = useLongPress();
  const days = Array.from({ length: 7 }, (_, n) => addDays(props.week, n));
  const rows = { gridTemplateRows: `auto repeat(${props.categories.length}, minmax(0, 1fr))` };

  return (
    <>
      <div className="meal-week page-body" style={rows} {...props.swipe}>
        <span />
        {days.map((date) => (
          <div
            key={dayKey(date)}
            className={`meal-day ${dayKey(date) === props.today ? "today" : ""}`}>
            {dayLabel(date, { weekday: "short", day: "numeric" })}
          </div>
        ))}
        {props.categories.map((category) => [
          <div
            className="meal-category"
            key={category.id}
            style={{ borderColor: category.color }}>
            {category.name}
          </div>,
          ...days.map((date) => {
            const slot = { day: dayKey(date), category: category.id };
            return (
              <div
                key={category.id + slot.day}
                role="button"
                aria-label={`${category.name}, ${dayLabel(date)}`}
                className="meal-slot glass"
                {...press(
                  () => props.onPick(slot),
                  () => props.onNew(slot),
                )}>
                {mealsOn(meals, slot.day, category.id).map((meal) => {
                  const recipe = recipes.find((r) => r.id === meal.recipeId);
                  return (
                    recipe && (
                      <button
                        key={meal.id}
                        className="meal"
                        style={{ background: category.color }}
                        onPointerDown={(e) => e.stopPropagation()}
                        onClick={(e) => {
                          e.stopPropagation();
                          props.onOpen(meal, slot.day);
                        }}>
                        {recipe.name}
                      </button>
                    )
                  );
                })}
              </div>
            );
          }),
        ])}
      </div>
      <p className="hint">
        Tap a space to pick a recipe. Hold it to add a new one.
      </p>
    </>
  );
}

function RecipeBox(props: {
  recipes: Recipe[];
  categories: MealCategory[];
  onOpen: (recipe: Recipe) => void;
}) {
  const [category, setCategory] = useState("");
  const [search, setSearch] = useState("");
  const found = findRecipes(props.recipes, category, search);
  return (
    <>
      <div className="row filter-row">
        <Choice<string>
          options={[
            { value: "", label: "All" },
            ...props.categories.map((c) => ({ value: c.id, label: c.name })),
          ]}
          value={category}
          onChange={setCategory}
        />
        <input
          className="search"
          placeholder="Search recipes"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>
      <div className="page-body recipe-grid">
        {found.length === 0 && (
          <p className="blank">
            {props.recipes.length === 0 ?
              "Tap + to add your first recipe."
            : "No recipes match."}
          </p>
        )}
        {found.map((recipe) => {
          const kind = categoryOf(props.categories, recipe.category);
          return (
            <button
              className="recipe glass"
              key={recipe.id}
              style={{ borderTopColor: kind?.color }}
              onClick={() => props.onOpen(recipe)}>
              <small>{kind?.name}</small>
              <b>{recipe.name}</b>
              <span>{recipe.description}</span>
            </button>
          );
        })}
      </div>
    </>
  );
}

function findRecipes(recipes: Recipe[], category: string, search: string) {
  const words = search.trim().toLowerCase();
  return recipes
    .filter((recipe) => !category || recipe.category === category)
    .filter((recipe) =>
      `${recipe.name}\n${recipe.ingredients}`.toLowerCase().includes(words),
    )
    .sort((a, b) => a.name.localeCompare(b.name));
}

function PickRecipe(props: {
  slot: Slot;
  recipes: Recipe[];
  categories: MealCategory[];
  onPick: (recipe: Recipe) => void;
  onNew: () => void;
  onClose: () => void;
}) {
  const [search, setSearch] = useState("");
  const [everything, setEverything] = useState(false);
  const kind = categoryOf(props.categories, props.slot.category);
  const found = findRecipes(
    props.recipes,
    everything ? "" : props.slot.category,
    search,
  );
  return (
    <Dialog
      title={`${kind?.name}, ${dayLabel(fromDayKey(props.slot.day))}`}
      onClose={props.onClose}>
      <div className="row">
        <input
          className="search"
          placeholder="Search recipes"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <Toggle
          label="Every category"
          on={everything}
          onChange={setEverything}
        />
      </div>
      <div className="pick-list">
        {found.map((recipe) => (
          <button key={recipe.id} onClick={() => props.onPick(recipe)}>
            {recipe.name}
          </button>
        ))}
        {found.length === 0 && <p className="empty-day">No recipes here yet</p>}
      </div>
      <footer className="dialog-foot">
        <button className="primary" onClick={props.onNew}>
          Add a new recipe
        </button>
      </footer>
    </Dialog>
  );
}

const MEAL_REPEATS = [
  { value: 0, label: "Doesn't repeat" },
  { value: 1, label: "Every day" },
  { value: 7, label: "Every week" },
  { value: 14, label: "Every 2 weeks" },
  { value: 28, label: "Every 4 weeks" },
];

function MealDetails(props: {
  meal: PlannedMeal;
  day: string;
  recipe: Recipe;
  onClose: () => void;
  onEdit: () => void;
}) {
  const { meal, day, recipe } = props;
  const [everyDays, setEveryDays] = useState(meal.everyDays);
  const [until, setUntil] = useState(meal.until);
  const changed = everyDays !== meal.everyDays || until !== meal.until;

  const saveRepeat = async () => {
    await mealsDoc.update((all) => ({
      ...all,
      plan: all.plan.map((m) =>
        m.id === meal.id ? { ...m, everyDays, until: everyDays ? until : "" } : m,
      ),
    }));
    props.onClose();
  };
  const removeDay = async () => {
    await mealsDoc.update((all) => withoutDay(all, meal.id, day));
    props.onClose();
  };
  const removeAll = async () => {
    await mealsDoc.update((all) => ({
      ...all,
      plan: all.plan.filter((m) => m.id !== meal.id),
    }));
    props.onClose();
  };

  return (
    <Dialog title={recipe.name} onClose={props.onClose}>
      {recipe.description && <p className="notes">{recipe.description}</p>}
      {ingredientLines(recipe).length > 0 && (
        <ul className="ingredients">
          {ingredientLines(recipe).map((line, idx) => (
            <li key={idx}>{line}</li>
          ))}
        </ul>
      )}
      <div className="fields">
        <Field label="Repeats">
          <select
            value={everyDays}
            onChange={(e) => setEveryDays(Number(e.target.value))}>
            {MEAL_REPEATS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </Field>
        {everyDays > 0 && (
          <Field label="Until (optional)">
            <input
              type="date"
              value={until}
              min={meal.date}
              onChange={(e) => setUntil(e.target.value)}
            />
          </Field>
        )}
      </div>
      <footer className="dialog-foot">
        {meal.everyDays > 0 && (
          <ConfirmButton
            label="Remove every one"
            confirm="Tap again to remove"
            onConfirm={removeAll}
          />
        )}
        <button className="danger" onClick={removeDay}>
          {meal.everyDays > 0 ? "Remove this day" : "Remove"}
        </button>
        <button onClick={props.onEdit}>Edit recipe</button>
        {changed && (
          <button className="primary" onClick={saveRepeat}>
            Save
          </button>
        )}
      </footer>
    </Dialog>
  );
}

function RecipeForm(props: {
  editing: EditingRecipe;
  categories: MealCategory[];
  onClose: () => void;
  onSaved: (recipe: Recipe) => void;
}) {
  const { recipe } = props.editing;
  const [name, setName] = useState(recipe?.name || "");
  const [category, setCategory] = useState(
    recipe?.category || props.editing.category || "dinner",
  );
  const [description, setDescription] = useState(recipe?.description || "");
  const [ingredients, setIngredients] = useState(recipe?.ingredients || "");
  const [problem, setProblem] = useState("");

  const save = async () => {
    if (!name.trim()) return setProblem("Give the recipe a name.");
    const saved: Recipe = {
      id: recipe?.id || newId(),
      name: name.trim(),
      category,
      description,
      ingredients,
    };
    await recipesDoc.update((all) =>
      recipe ?
        all.map((r) => (r.id === recipe.id ? saved : r))
      : [...all, saved],
    );
    props.onSaved(saved);
  };

  const remove = async () => {
    await mealsDoc.update((all) => ({
      ...all,
      plan: all.plan.filter((meal) => meal.recipeId !== recipe!.id),
    }));
    await recipesDoc.update((all) => all.filter((r) => r.id !== recipe!.id));
    props.onClose();
  };

  return (
    <Dialog wide title={recipe ? "Edit recipe" : "New recipe"} onClose={props.onClose}>
      <Field label="Name">
        <input value={name} onChange={(e) => setName(e.target.value)} />
      </Field>
      <Choice<string>
        options={props.categories.map((c) => ({ value: c.id, label: c.name }))}
        value={category}
        onChange={setCategory}
      />
      <div className="fields">
        <Field label="Ingredients, one on each line">
          <textarea
            rows={7}
            value={ingredients}
            onChange={(e) => setIngredients(e.target.value)}
          />
        </Field>
        <Field label="Description and steps">
          <textarea
            rows={7}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </Field>
      </div>
      {problem && <p className="notice">{problem}</p>}
      <footer className="dialog-foot">
        {recipe && (
          <ConfirmButton
            label="Delete"
            confirm="Delete it and its planned meals"
            onConfirm={remove}
          />
        )}
        <button onClick={props.onClose}>Cancel</button>
        <button className="primary" onClick={save}>
          Save
        </button>
      </footer>
    </Dialog>
  );
}

function ShoppingList(props: { week: Date }) {
  const meals = useDoc(mealsDoc);
  const recipes = useDoc(recipesDoc);
  const lines = shoppingList(meals, recipes, props.week);
  const week = dayKey(props.week);
  const bought = meals.bought.week === week ? meals.bought.lines : [];

  const toggle = (line: string) =>
    mealsDoc.update((all) => {
      const before = all.bought.week === week ? all.bought.lines : [];
      return {
        ...all,
        bought: {
          week,
          lines:
            before.includes(line) ?
              before.filter((l) => l !== line)
            : [...before, line],
        },
      };
    });

  return (
    <div className="page-body shopping glass">
      {lines.length === 0 && (
        <p className="blank">
          The ingredients of this week's planned meals show here.
        </p>
      )}
      {lines.map(({ line, meals: count }) => {
        const on = bought.includes(line);
        return (
          <button
            key={line}
            className={`task ${on ? "done" : ""}`}
            onClick={() => toggle(line)}>
            <span className={`check ${on ? "on" : ""}`}>{on && "✓"}</span>
            <span className="task-text">
              {line}
              {count > 1 && <small> for {count} meals</small>}
            </span>
          </button>
        );
      })}
    </div>
  );
}

function Categories(props: { categories: MealCategory[]; onClose: () => void }) {
  const [edited, setEdited] = useState(props.categories);
  const change = (id: string, fields: Partial<MealCategory>) =>
    setEdited((all) => all.map((c) => (c.id === id ? { ...c, ...fields } : c)));
  const save = async () => {
    await mealsDoc.update((all) => ({
      ...all,
      categories: edited.map((c, idx) => ({
        ...c,
        name: c.name.trim() || props.categories[idx].name,
      })),
    }));
    props.onClose();
  };
  return (
    <Dialog title="Meal categories" onClose={props.onClose}>
      {edited.map((category) => (
        <div className="category-row" key={category.id}>
          <input
            aria-label="Name"
            value={category.name}
            onChange={(e) => change(category.id, { name: e.target.value })}
          />
          <ColorPicker
            value={category.color}
            onChange={(color) => change(category.id, { color })}
          />
          <Toggle
            label="Show"
            on={!category.hidden}
            onChange={(on) => change(category.id, { hidden: !on })}
          />
        </div>
      ))}
      <footer className="dialog-foot">
        <button onClick={props.onClose}>Cancel</button>
        <button className="primary" onClick={save}>
          Save
        </button>
      </footer>
    </Dialog>
  );
}
