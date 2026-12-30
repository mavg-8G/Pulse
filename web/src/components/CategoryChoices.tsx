import type { Category } from '../lib/types'

export function CategoryChoices({ categories, selectedId, onSelect }: {
  categories: Category[]
  selectedId: string
  onSelect: (category: Category) => void
}) {
  const active = categories.filter((category) => !category.archived)
  const parentId = categories.find((category) => category.id === selectedId)?.parent_id || selectedId
  const parents = active.filter((category) => !category.parent_id)
  const children = parentId ? active.filter((category) => category.parent_id === parentId) : []

  return (
    <>
      <div className="chips">
        {parents.map((category) => (
          <button type="button" key={category.id} className="chip" aria-pressed={selectedId === category.id} onClick={() => onSelect(category)}>
            <span aria-hidden="true">{category.icon}</span>
            {category.name}
          </button>
        ))}
      </div>
      {children.length > 0 && (
        <div className="chips" style={{ marginTop: 8 }}>
          {children.map((category) => (
            <button type="button" key={category.id} className="chip" aria-pressed={selectedId === category.id} onClick={() => onSelect(category)}>
              {category.name}
            </button>
          ))}
        </div>
      )}
    </>
  )
}
