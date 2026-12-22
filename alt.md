a completly node based notes app.
workspace -> nodes (id, content, parent_id, child_id)

# content format {{{
workspace name: main
- one
  - one one
  - one two
- two
  - two one
  - two two
  - two three
- tree
  - [some-image]
  - tl-draw app in a modal

stroed as:

node1:
- one
  nodeId: node2
- two
  nodeId: node3
- tree
  nodeId: node4

node2:
- one one
- one two

node3:
- two one
- two two
- two three

node3:
- [image-url size-x-y]
- tl-draw-data
}}}
