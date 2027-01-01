# Components

Draw a button once and use it a hundred times. Change the main component, and every instance follows.

## Create a component

1. Select a frame or a group of layers.
2. Press [[Ctrl Alt K]], or choose **Create component** in the right-click menu.

It appears under **Components** in the card at the left. Drag it from there to place an instance, or click it to choose a variant first.

## Work with instances

An instance follows its main component, and can still have its own text, icon or color.

| In the right-click menu | What it does |
| --- | --- |
| Go to main component | Takes you to the original |
| Swap instance | Replaces it with another component and keeps your changes where they fit |
| Reset all changes | Goes back to the main component |
| Detach instance | Turns it into plain layers. Also [[Ctrl Alt B]] |
| Select all instances | Selects every one on the page |

## Add variants

A variant is another version of the same component, such as a primary and a quiet button.

1. Select the main component.
2. Open **Properties**, choose **+** and create a property, for example `Type`.
3. Choose **Add value** and name it, for example `Quiet`.
4. Pick that value on the main component and change how it looks.

Your changes now belong to that value. On an instance, choose the value from the menu in Properties.

If two properties are set to something other than the first value, a change is saved to the one you picked last.

## Remove a component

**Remove component** keeps the drawing and turns every instance into plain layers. To remove the drawing as well, delete the layer.
