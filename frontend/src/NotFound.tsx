import { Anchor, Stack, Text, Title } from "@mantine/core";
import { Link } from "react-router";
import { ROUTES } from "./routes";

// An address that isn't a page, or a run that doesn't exist. #37 turns this into the 404 page.
export function NotFound() {
  return (
    <Stack gap="md" align="flex-start">
      <Title order={1}>Page not found</Title>
      <Text>
        This address doesn't exist. Go to the{" "}
        <Anchor component={Link} to={ROUTES.runs} underline="always">
          run library
        </Anchor>
        .
      </Text>
    </Stack>
  );
}
